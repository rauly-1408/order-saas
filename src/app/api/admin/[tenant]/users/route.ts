import { attendanceTimeline } from "@/app/lib/attendance";
import { shiftHistories } from "@/app/lib/attendanceHistory";
import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin, getSessionFromRequest } from "@/app/lib/auth";
import { createEmployeeInvitation } from "@/app/lib/employeeInvitation";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { hashPassword } from "@/app/lib/password";
import { CASH_PIN, pinSecret } from "@/app/lib/cashTerminal";
import { emailConfigured, sendEmail, tempPasswordEmail } from "@/app/lib/email";
import { asPosition, defaultStationCategories, parseEmployeePermissions, type Puesto } from "@/app/lib/roles";

// Envía la contraseña temporal al email del usuario (si hay servicio de email).
async function mailPassword(req: NextRequest, tenantId: string, email: string, password: string, reset: boolean): Promise<boolean> {
  if (!emailConfigured()) return false;
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true, name: true } });
  if (!t) return false;
  return sendEmail({ to: email, ...tempPasswordEmail({ restaurant: t.name, email, password, loginUrl: `${new URL(req.url).origin}/admin/${t.slug}/login`, reset }) });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Configuración → Usuarios y permisos. Cada usuario tiene un puesto:
//   «Gerente» (TENANT_ADMIN): todo el restaurante.
//   Encargado, Caja, Camarero, Cocina o Barra (STORE_MANAGER + position): cada
//   uno lo suyo (lib/roles.ts), y si se elige, de un solo local.
// La contraseña inicial la genera el panel y se enseña una sola vez.
// Ver docs/USUARIOS-Y-PUESTOS.md
const ROLES = ["TENANT_ADMIN", "STORE_MANAGER"] as const;

// El puesto elegido (o el permiso antiguo «role») → rol y puesto guardados.
function readPuesto(b: Record<string, unknown>): { role: (typeof ROLES)[number]; position: string | null } | null {
  if (b.puesto === "GERENTE") return { role: "TENANT_ADMIN", position: null };
  const position = asPosition(b.puesto);
  if (position) return { role: "STORE_MANAGER", position };
  if (ROLES.includes(b.role as (typeof ROLES)[number])) return { role: b.role as (typeof ROLES)[number], position: null };
  return null;
}
const tenantCategories = (tenantId: string) => prisma.category.findMany({ where: { tenantId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } });
// Secciones de cocina o barra: las elegidas que sean de la carta; si no se elige, las de por defecto.
async function stationCategories(tenantId: string, puesto: Puesto | null, raw: unknown, current: string[] = []): Promise<string[]> {
  if (puesto !== "COCINA" && puesto !== "BARRA") return [];
  const cats = await tenantCategories(tenantId);
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === "string" && cats.some((c) => c.id === x));
  return current.length ? current : defaultStationCategories(puesto, cats);
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+[1-9]\d{6,14}$/;
const normalizePhone = (value: unknown) => typeof value === "string" ? value.trim().replace(/[\s()-]/g, "") : "";
const invalidPhone = () => NextResponse.json({ error: "Introduce el teléfono con prefijo internacional, por ejemplo +34." }, { status: 400 });

async function ctx(req: NextRequest) {
  const parts = new URL(req.url).pathname.split("/");
  const slug = parts[parts.indexOf("admin") + 1];
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return { error: NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 }) };
  const denied = await denyUnlessTenantAdmin(req, tenant.id);
  if (denied) return { error: denied };
  const session = (await getSessionFromRequest(req))!;
  return { tenantId: tenant.id, me: session.userId, session };
}

// Contraseña temporal legible: 3 bloques de 4 (sin letras que se confunden).
function tempPassword(): string {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => a[randomInt(a.length)]).join("")).join("-");
}

async function list(tenantId: string, me: string) {
  const users = await prisma.user.findMany({
    where: { tenantId },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: { id: true, email: true, name: true, role: true, position: true, canCharge: true, stationCategoryIds: true, active: true, storeId: true, seesTakings: true, lastLoginAt: true, cashPinHash: true, employeePhone: true, employeeInviteExpiresAt: true, employeePermissions: true },
  });
  const states = await prisma.attendanceState.findMany({ where: { tenantId, userId: { in: users.map(u => u.id) } }, select: { userId: true, status: true, since: true } });
  const byUser = new Map(states.map(s => [s.userId, s]));
  const latest = await prisma.attendanceEvent.findMany({
    where: { tenantId, action: "CLOCK_IN", userId: { in: users.map(user => user.id) } },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }], distinct: ["userId"],
  });
  const histories = await shiftHistories(tenantId, latest.map(start => start.id));
  const totals = new Map<string, { entry: string; work: number; breaks: number }>();
  const now = Date.now();
  for (const start of latest) {
    const shift = histories.get(start.id);
    const time = shift ? attendanceTimeline(shift.events, now) : null;
    if (shift && time) totals.set(start.userId, { entry: shift.events[0].occurredAt, work: time.work, breaks: time.breaks });
  }
  return users.map(({ cashPinHash, ...u }) => ({ ...u, hasCashPin: Boolean(cashPinHash), employeeInviteExpired: Boolean(u.employeeInviteExpiresAt && u.employeeInviteExpiresAt.getTime() <= now), me: u.id === me, attendanceTotals: totals.get(u.id), attendanceStatus: byUser.get(u.id)?.status ?? "OFF_SHIFT", attendanceSince: byUser.get(u.id)?.since ?? null }));
}

export async function GET(req: NextRequest) {
  const c = await ctx(req);
  if ("error" in c) return c.error;
  if (new URL(req.url).searchParams.get("activity") === "recent") {
    const activity = await prisma.employeeOperation.findMany({
      where: { tenantId: c.tenantId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: { id: true, employeeId: true, storeId: true, action: true, details: true, createdAt: true },
    });
    return NextResponse.json({ activity }, { headers: { "Cache-Control": "no-store" } });
  }
  const stores = await prisma.store.findMany({ where: { tenantId: c.tenantId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } });
  return NextResponse.json({ users: await list(c.tenantId, c.me), stores, categories: await tenantCategories(c.tenantId) });
}

// POST { email, name, puesto, storeId, canCharge?, stationCategoryIds? } → crea el usuario y devuelve su contraseña temporal.
export async function POST(req: NextRequest) {
  const c = await ctx(req);
  if ("error" in c) return c.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const employeePhone = normalizePhone(b.phone);
  if (employeePhone && !PHONE.test(employeePhone)) return invalidPhone();
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  const { role, position } = readPuesto(b) ?? { role: "STORE_MANAGER" as const, position: "CAJA" };
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  if ((email || role === "TENANT_ADMIN") && !EMAIL.test(email)) return NextResponse.json({ error: "Email no válido" }, { status: 400 });
  if (!email && !name) return NextResponse.json({ error: "Escribe el nombre del empleado." }, { status: 400 });

  const storeId = role === "STORE_MANAGER" && typeof b.storeId === "string" && b.storeId ? b.storeId : null;
  const stationCategoryIds = await stationCategories(c.tenantId, asPosition(position), b.stationCategoryIds);
  if (storeId && !(await prisma.store.findFirst({ where: { id: storeId, tenantId: c.tenantId } }))) return NextResponse.json({ error: "Local no válido" }, { status: 400 });
  if (email && await prisma.user.findUnique({ where: { email } })) return NextResponse.json({ error: "Ese email ya tiene una cuenta" }, { status: 400 });
  const password = tempPassword();
  const created = await prisma.user.create({
    data: {
      email: email || null,
      employeePhone: employeePhone || null,
      name: name || null,
      role,
      position,
      canCharge: typeof b.canCharge === "boolean" ? b.canCharge : true,
      stationCategoryIds,
      storeId,
      tenantId: c.tenantId,
      password: await hashPassword(password),
    },
  });
  await employeeOperation(c.session, c.tenantId, storeId, "EMPLOYEE_CREATE", created.id);
  const emailed = Boolean(email && await mailPassword(req, c.tenantId, email, password, false));
  return NextResponse.json({ users: await list(c.tenantId, c.me), createdId: created.id, ...(email && { password, emailed }) });
}

// PATCH { id, puesto?, storeId?, active?, name?, seesTakings?, canCharge?, stationCategoryIds?, resetPassword? }
export async function PATCH(req: NextRequest) {
  const c = await ctx(req);
  if ("error" in c) return c.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const user = typeof b.id === "string" ? await prisma.user.findFirst({ where: { id: b.id, tenantId: c.tenantId } }) : null;
  if (!user) return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });

  if (b.invite === true) {
    const employeePhone = b.phone === undefined ? user.employeePhone : normalizePhone(b.phone) || null;
    if (employeePhone && !PHONE.test(employeePhone)) return invalidPhone();
    const { token, ...data } = createEmployeeInvitation();
    const result = await prisma.user.updateMany({
      where: { id: user.id, tenantId: c.tenantId, active: true, role: "STORE_MANAGER", email: null, updatedAt: user.updatedAt },
      data: { ...data, employeePhone },
    });
    if (!result.count) return NextResponse.json({ error: "No se pudo generar el enlace. Comprueba el estado del empleado y vuelve a intentarlo." }, { status: 409 });
    return NextResponse.json({ users: await list(c.tenantId, c.me), invitation: token, employeePhone }, { headers: { "Cache-Control": "no-store" } });
  }

  const changing = b.puesto !== undefined || b.role !== undefined;
  const chosen = changing ? readPuesto(b) : { role: user.role as (typeof ROLES)[number], position: user.position };
  if (!chosen) return NextResponse.json({ error: "Puesto no válido" }, { status: 400 });
  const { role, position } = chosen;
  if (role === "TENANT_ADMIN" && !user.email) return NextResponse.json({ error: "Para convertirlo en gerente, primero debe tener correo." }, { status: 400 });
  const employeePermissions = b.employeePermissions === undefined ? undefined : parseEmployeePermissions(b.employeePermissions);
  if (employeePermissions === null || (employeePermissions && role !== "STORE_MANAGER")) return NextResponse.json({ error: "Permisos de empleado no válidos." }, { status: 400 });
  if (b.cashPin !== undefined && b.cashPin !== null && (role !== "STORE_MANAGER" || typeof b.cashPin !== "string" || !CASH_PIN.test(b.cashPin))) {
    return NextResponse.json({ error: "El PIN del empleado debe tener cuatro cifras." }, { status: 400 });
  }
  const pinChanged = b.cashPin !== undefined || role !== "STORE_MANAGER" && Boolean(user.cashPinHash);
  const cashPinHash = typeof b.cashPin === "string" ? await hashPassword(pinSecret(user.id, b.cashPin)) : null;
  const active = typeof b.active === "boolean" ? b.active : user.active;
  if (user.id === c.me && (!active || role !== user.role || position !== user.position)) return NextResponse.json({ error: "No puedes quitarte el acceso ni cambiar tu propio puesto" }, { status: 400 });
  let storeId = b.storeId !== undefined ? (typeof b.storeId === "string" && b.storeId ? b.storeId : null) : user.storeId;
  if (role !== "STORE_MANAGER") storeId = null;
  if (storeId && !(await prisma.store.findFirst({ where: { id: storeId, tenantId: c.tenantId } }))) return NextResponse.json({ error: "Local no válido" }, { status: 400 });

  const stationCategoryIds = await stationCategories(c.tenantId, asPosition(position), b.stationCategoryIds, position === user.position ? user.stationCategoryIds : []);
  const password = b.resetPassword === true && user.email ? tempPassword() : null;
  const passwordHash = password ? await hashPassword(password) : null;
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"team:" + c.tenantId}))`;
    if (user.role === "TENANT_ADMIN" && user.active && (role !== "TENANT_ADMIN" || !active)) {
      const admins = await tx.user.count({ where: { tenantId: c.tenantId, role: "TENANT_ADMIN", active: true } });
      if (admins <= 1) return "last-manager";
    }
    const result = await tx.user.updateMany({
      where: { id: user.id, tenantId: c.tenantId, updatedAt: user.updatedAt },
      data: {
        role,
        position,
        stationCategoryIds,
        active,
        ...(!active && { employeeInviteHash: null, employeeInviteExpiresAt: null }),
        storeId,
        ...(employeePermissions && { employeePermissions }),
        ...(pinChanged && { cashPinHash, cashPinChangedAt: cashPinHash ? new Date() : null, cashPinAttempts: 0, cashPinRetryAt: null }),
        ...(typeof b.canCharge === "boolean" && { canCharge: b.canCharge }),
        ...(typeof b.seesTakings === "boolean" && { seesTakings: b.seesTakings }),
        ...(typeof b.name === "string" && { name: b.name.trim().slice(0, 80) || null }),
        ...(passwordHash && { password: passwordHash, passwordChangedAt: new Date() }),
      },
    });
    if (!result.count) return "conflict";
    await employeeOperation(c.session, c.tenantId, storeId, "EMPLOYEE_UPDATE", user.id, tx);
    if (pinChanged) await employeeOperation(c.session, c.tenantId, storeId, cashPinHash ? "EMPLOYEE_PIN_SET" : "EMPLOYEE_PIN_REMOVE", user.id, tx);
    return "ok";
  });
  if (updated === "last-manager") return NextResponse.json({ error: "Tiene que quedar al menos un gerente" }, { status: 400 });
  if (updated === "conflict") return NextResponse.json({ error: "El empleado se acaba de actualizar. Vuelve a intentarlo." }, { status: 409 });
  const emailed = password && user.email ? await mailPassword(req, c.tenantId, user.email, password, true) : false;
  return NextResponse.json({ users: await list(c.tenantId, c.me), ...(password && { password, emailed }) });
}
