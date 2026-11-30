import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/app/lib/auth";
import { CASH_IDLE_MS, EXISTING_CASH_PIN, CASH_TERMINAL_COOKIE, CASH_TERMINAL_DAYS, canUseCashPin, pinSecret, terminalEnabled, terminalTokenHash } from "@/app/lib/cashTerminal";
import { verifyPassword } from "@/app/lib/password";
import { accessOf } from "@/app/lib/roles";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { prisma } from "@/app/lib/prisma";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/app/lib/session";

export const runtime = "nodejs";

type Context = { params: Promise<{ tenant: string }> };
const cookie = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/" };
const deviceAge = CASH_TERMINAL_DAYS * 86_400;
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status: number) => json({ error: message }, status);
const randomToken = () => randomBytes(32).toString("hex");

async function loadDevice(request: NextRequest, slug: string, requireEnabled = true) {
  const token = request.cookies.get(CASH_TERMINAL_COOKIE)?.value;
  if (!token || !/^[\da-f]{64}$/.test(token)) return null;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return null;
  const device = await prisma.cashTerminal.findFirst({ where: { tokenHash: terminalTokenHash(token), tenantId: tenant.id, expiresAt: { gt: new Date() } } });
  return device && (!requireEnabled || await terminalEnabled(device)) ? device : null;
}

export async function GET(request: NextRequest, { params }: Context) {
  const { tenant: slug } = await params;
  const device = await loadDevice(request, slug);
  if (!device) return error("Este terminal no está habilitado.", 404);
  const employees = await prisma.user.findMany({
    where: { tenantId: device.tenantId, role: "STORE_MANAGER", active: true, cashPinHash: { not: null } },
    select: { id: true, role: true, position: true, active: true, storeId: true, cajaUntil: true, cajaCloseDay: true, cashPinHash: true, name: true, email: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return json({ employees: employees.filter((employee) => canUseCashPin(employee, device.storeId)).map(({ id, name, email }) => ({ id, name: name || email?.split("@")[0] || "Empleado" })) });
}

export async function POST(request: NextRequest, { params }: Context) {
  // Estos POST solo se originan en el panel, desde el mismo sitio y con JSON.
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host") || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return error("Solicitud no permitida.", 403);
  }
  const { tenant: slug } = await params;
  const body = await request.json().catch(() => null);
  if (body?.action === "setup") {
    const session = await getSessionFromRequest(request);
    const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    if (!tenant || !session || session.role !== "TENANT_ADMIN" || session.tenantId !== tenant.id) return error("Solo un gerente puede habilitar el terminal.", 403);
    const store = typeof body.storeId === "string" ? await prisma.store.findFirst({ where: { id: body.storeId, tenantId: tenant.id, active: true }, select: { id: true } }) : null;
    if (!store) return error("Elige un local activo.", 400);
    const token = randomToken();
    const previous = request.cookies.get(CASH_TERMINAL_COOKIE)?.value;
    await prisma.$transaction(async (tx) => {
      await tx.cashTerminal.deleteMany({ where: { tenantId: tenant.id, OR: [{ expiresAt: { lte: new Date() } }, ...(previous ? [{ tokenHash: terminalTokenHash(previous) }] : [])] } });
      const terminal = await tx.cashTerminal.create({ data: { tokenHash: terminalTokenHash(token), tenantId: tenant.id, storeId: store.id, managerId: session.userId, expiresAt: new Date(Date.now() + deviceAge * 1000) } });
      await employeeOperation(session, tenant.id, store.id, "PIN_TERMINAL_ENABLE", terminal.id, tx);
    });
    const response = json({ ok: true });
    response.cookies.set(CASH_TERMINAL_COOKIE, token, { ...cookie, maxAge: deviceAge });
    response.cookies.set(SESSION_COOKIE, "", { ...cookie, maxAge: 0 });
    return response;
  }

  const device = await loadDevice(request, slug, body?.action !== "remove");
  if (!device) return error("Este terminal no está habilitado.", 404);

  if (body?.action === "unlock") {
    if (typeof body.employeeId !== "string" || typeof body.pin !== "string" || !EXISTING_CASH_PIN.test(body.pin)) return error("Elige un empleado e introduce su PIN.", 400);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CashTerminal" WHERE id = ${device.id} FOR UPDATE`;
      const terminal = await tx.cashTerminal.findUnique({ where: { id: device.id } });
      const now = new Date();
      if (!terminal || terminal.expiresAt <= now) return { status: 404 };
      const windowActive = Boolean(terminal.attemptResetAt && terminal.attemptResetAt > now);
      if (windowActive && terminal.attempts >= 5) return { status: 429 };
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${body.employeeId} AND "tenantId" = ${terminal.tenantId} FOR UPDATE`;
      const employee = await tx.user.findFirst({ where: { id: body.employeeId, tenantId: terminal.tenantId } });
      const employeeWindow = Boolean(employee?.cashPinRetryAt && employee.cashPinRetryAt > now);
      if (employee && employeeWindow && employee.cashPinAttempts >= 5) return { status: 429 };
      if (!employee || !canUseCashPin(employee, terminal.storeId) || !employee.cashPinHash || !employee.cashPinChangedAt ||
          !(await verifyPassword(pinSecret(employee.id, body.pin), employee.cashPinHash))) {
        const terminalAttempts = windowActive ? terminal.attempts + 1 : 1;
        const retryAt = new Date(now.getTime() + 15 * 60_000);
        await tx.cashTerminal.update({ where: { id: terminal.id }, data: { attempts: terminalAttempts, attemptResetAt: windowActive && terminalAttempts < 5 ? terminal.attemptResetAt : retryAt } });
        if (employee && canUseCashPin(employee, terminal.storeId)) {
          const attempts = employeeWindow ? employee.cashPinAttempts + 1 : 1;
          await tx.user.update({ where: { id: employee.id }, data: { cashPinAttempts: attempts, cashPinRetryAt: employeeWindow && attempts < 5 ? employee.cashPinRetryAt : retryAt } });
        }
        return { status: 401 };
      }
      const nonce = randomToken();
      await tx.cashTerminal.update({
        where: { id: terminal.id },
        data: { currentUserId: employee.id, sessionNonce: nonce, idleUntil: new Date(now.getTime() + CASH_IDLE_MS), attempts: 0, attemptResetAt: null },
      });
      await tx.user.update({ where: { id: employee.id }, data: { cashPinAttempts: 0, cashPinRetryAt: null, lastLoginAt: now } });
      await employeeOperation({ userId: employee.id, email: employee.email ?? "", role: employee.role, tenantId: employee.tenantId }, terminal.tenantId, terminal.storeId, "PIN_LOGIN", terminal.id, tx);
      return { status: 200, home: accessOf(employee).home, token: await createSessionToken({ userId: employee.id, email: employee.email ?? "", role: employee.role, tenantId: employee.tenantId, terminalId: terminal.id, terminalNonce: nonce, terminalPinVersion: employee.cashPinChangedAt.toISOString() }) };
    });
    if (!result.token) return error(result.status === 429 ? "Demasiados intentos. Espera 15 minutos." : result.status === 404 ? "Este terminal no está habilitado." : "Empleado o PIN incorrecto.", result.status);
    const response = json({ ok: true, home: result.home });
    response.cookies.set(SESSION_COOKIE, result.token, { ...cookie, maxAge: SESSION_MAX_AGE });
    return response;
  }

  const session = await getSessionFromRequest(request);
  if (body?.action === "remove") {
    if (!session || session.role !== "TENANT_ADMIN" || session.tenantId !== device.tenantId) return error("Solo un gerente puede retirar el terminal.", 403);
    await prisma.cashTerminal.deleteMany({ where: { id: device.id } });
    const response = json({ ok: true });
    response.cookies.set(CASH_TERMINAL_COOKIE, "", { ...cookie, maxAge: 0 });
    return response;
  }
  if (!session || session.terminalId !== device.id || !session.terminalNonce) return error("La caja está bloqueada.", 401);
  const where = { id: device.id, sessionNonce: session.terminalNonce, idleUntil: { gt: new Date() } };
  if (body?.action === "activity") {
    const idleUntil = new Date(Date.now() + CASH_IDLE_MS);
    const changed = await prisma.cashTerminal.updateMany({ where, data: { idleUntil } });
    return changed.count ? json({ idleUntil }) : error("La caja está bloqueada.", 401);
  }
  if (body?.action === "lock") {
    const changed = await prisma.cashTerminal.updateMany({ where, data: { currentUserId: null, sessionNonce: null, idleUntil: null } });
    if (!changed.count) return error("La caja está bloqueada.", 401);
    const response = json({ ok: true });
    response.cookies.set(SESSION_COOKIE, "", { ...cookie, maxAge: 0 });
    return response;
  }
  return error("Operación no válida.", 400);
}
