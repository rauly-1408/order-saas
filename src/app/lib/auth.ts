import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { accessOf, canManageTenant, parseEmployeePermissions, type Access } from "@/app/lib/roles";
import { prisma } from "@/app/lib/prisma";
import { CASH_TERMINAL_COOKIE, canUseCashPin, terminalEnabled, terminalTokenHash } from "@/app/lib/cashTerminal";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  createSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "@/app/lib/session";

// Helpers de sesión para el lado servidor (Node runtime).
// El middleware NO usa este módulo: usa session.ts directamente (edge-safe).

export async function setSessionCookie(payload: SessionPayload): Promise<void> {
  const token = await createSessionToken(payload);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

// La firma del token no basta: se comprueba en la base de datos que el usuario
// sigue activo y se toman su rol y su local actuales. Así, desactivar a un
// empleado o cambiarle el permiso (Configuración → Usuarios) vale al momento.
async function fresh(payload: SessionPayload | null, terminalToken?: string): Promise<SessionPayload | null> {
  if (!payload) return null;
  const user = await prisma.user.findUnique({ where: { id: payload.userId }, select: { active: true, role: true, tenantId: true, storeId: true, email: true, seesTakings: true, passwordChangedAt: true, position: true, canCharge: true, stationCategoryIds: true, cajaUntil: true, cajaCloseDay: true, cashPinHash: true, cashPinChangedAt: true, employeePermissions: true } });
  if (!user || !user.active) return null;
  // Tras cambiar la contraseña, las sesiones abiertas antes (otros móviles) se cierran.
  if (user.passwordChangedAt && (payload.issuedAt ?? 0) < Math.floor(user.passwordChangedAt.getTime() / 1000)) return null;
  let storeId = user.storeId;
  let terminalIdleUntil: string | undefined;
  if (payload.terminalId) {
    if (!terminalToken || !payload.terminalNonce || !user.cashPinChangedAt || user.cashPinChangedAt.toISOString() !== payload.terminalPinVersion) return null;
    const now = new Date();
    const terminal = await prisma.cashTerminal.findFirst({
      where: { id: payload.terminalId, tokenHash: terminalTokenHash(terminalToken), tenantId: user.tenantId ?? "", currentUserId: payload.userId, sessionNonce: payload.terminalNonce, idleUntil: { gt: now }, expiresAt: { gt: now } },
    });
    if (!terminal || !canUseCashPin(user, terminal.storeId) || !(await terminalEnabled(terminal))) return null;
    storeId = terminal.storeId;
    terminalIdleUntil = terminal.idleUntil?.toISOString();
  }
  return {
    ...payload,
    email: user.email ?? "",
    role: user.role,
    tenantId: user.tenantId,
    storeId,
    terminalIdleUntil,
    employeePermissions: parseEmployeePermissions(user.employeePermissions) ?? {},
    seesTakings: accessOf(user).takings,
    position: user.position,
    canCharge: user.canCharge,
    stationCategoryIds: user.stationCategoryIds,
    cajaUntil: user.cajaUntil,
    cajaCloseDay: user.cajaCloseDay,
  };
}

// Para Server Components / Server Actions.
export async function getSession(): Promise<SessionPayload | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return fresh(await verifySessionToken(token), jar.get(CASH_TERMINAL_COOKIE)?.value);
}

// Para Route Handlers (tienen acceso a req.cookies).
export async function getSessionFromRequest(
  req: NextRequest
): Promise<SessionPayload | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return fresh(await verifySessionToken(token), req.cookies.get(CASH_TERMINAL_COOKIE)?.value);
}

export type { SessionPayload };

// Guard para Route Handlers de /api/admin/[tenant]/... (carta, personalización,
// configuración): exige sesión, que el usuario pertenezca a ese tenant (o sea
// SUPERADMIN) y que pueda gestionarlo (no STORE_MANAGER). Devuelve la respuesta
// de error a retornar, o null si tiene acceso.
export async function denyUnlessTenantAdmin(
  req: NextRequest,
  tenantId: string
): Promise<NextResponse | null> {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (session.role !== "SUPERADMIN" && session.tenantId !== tenantId) {
    return NextResponse.json({ error: "Prohibido" }, { status: 403 });
  }
  if (!canManageTenant(session.role)) {
    return NextResponse.json({ error: "Tu usuario solo puede gestionar pedidos" }, { status: 403 });
  }
  return null;
}

// Para páginas del panel reservadas a quien gestiona el restaurante. El layout
// (panel) ya garantiza sesión y tenant; aquí se filtra por rol.
export async function requireManagerPage(tenant: string): Promise<void> {
  const session = await getSession();
  if (!session) redirect(`/admin/${tenant}/login`);
  if (!canManageTenant(session.role)) redirect(`/admin/${tenant}/${accessOf(session).home}`);
}

// Para las pantallas del día a día: cada puesto entra solo a lo suyo (la caja
// a Caja, el camarero a Mesas, cocina y barra a Pedidos). Ver lib/roles.ts
export async function requireAreaPage(tenant: string, area: "pedidos" | "caja" | "mesas" | "facturas" | "reports"): Promise<Access> {
  const session = await getSession();
  if (!session) redirect(`/admin/${tenant}/login`);
  const access = accessOf(session);
  if (!access[area]) redirect(`/admin/${tenant}/${access.home}`);
  return access;
}

// Lo mismo para las rutas de la API: la respuesta de error, o null si puede.
export function denyUnlessArea(session: SessionPayload, area: keyof Omit<Access, "station" | "home">): NextResponse | null {
  if (accessOf(session)[area]) return null;
  return NextResponse.json({ error: "Tu puesto no tiene acceso a esto. Pídeselo al gerente." }, { status: 403 });
}
