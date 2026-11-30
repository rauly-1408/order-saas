import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { getSessionFromRequest } from "@/app/lib/auth";
import { isAttendanceOrigin, shiftHistory } from "@/app/lib/attendanceHistory";
import { nextAttendanceStatus, type AttendanceAction, type AttendanceStatus } from "@/app/lib/attendance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ tenant: string }> };
const actions = ["CLOCK_IN", "START_BREAK", "END_BREAK", "CLOCK_OUT"] as const;
const statuses = ["OFF_SHIFT", "WORKING", "ON_BREAK"] as const;

async function authorize(req: NextRequest, ctx: Context) {
  const session = await getSessionFromRequest(req);
  if (!session?.tenantId) return null;
  const { tenant } = await ctx.params;
  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { id: true } });
  if (!t || t.id !== session.tenantId) return null;
  return { tenantId: t.id, userId: session.userId, storeId: session.storeId ?? null };
}

export async function GET(req: NextRequest, ctx: Context) {
  const actor = await authorize(req, ctx);
  if (!actor) return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  const snapshot = await prisma.$transaction(async (tx) => {
    const key = { tenantId: actor.tenantId, userId: actor.userId };
    const state = await tx.attendanceState.findUnique({ where: { tenantId_userId: key } });
    const start = await tx.attendanceEvent.findFirst({ where: { ...key, action: "CLOCK_IN" }, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }] });
    const events = start ? (await shiftHistory(start, tx)).events : [];
    return { status: state?.status ?? "OFF_SHIFT", since: state?.since ?? null, version: state?.version ?? 0, events, serverNow: new Date() };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, ctx: Context) {
  const actor = await authorize(req, ctx);
  if (!actor) return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  if (!isAttendanceOrigin(req)) return NextResponse.json({ error: "Origen no autorizado" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body || !actions.includes(body.action) || !Number.isSafeInteger(body.version) || body.version < 0) return NextResponse.json({ error: "Acción o versión inválida" }, { status: 400 });
  const key = { tenantId: actor.tenantId, userId: actor.userId };
  try {
    const result = await prisma.$transaction(async tx => {
      const current = await tx.attendanceState.upsert({ where: { tenantId_userId: key }, create: key, update: {} });
      if (current.version !== body.version || !statuses.includes(current.status as AttendanceStatus)) return null;
      const next = nextAttendanceStatus(current.status as AttendanceStatus, body.action as AttendanceAction);
      if (!next) return null;
      const now = new Date();
      const changed = await tx.attendanceState.updateMany({ where: { ...key, version: current.version }, data: { status: next, since: now, version: { increment: 1 } } });
      if (changed.count !== 1) return null;
      await tx.attendanceEvent.create({ data: { ...key, storeId: actor.storeId, action: body.action, occurredAt: now, createdAt: now, recordedBy: actor.userId } });
      return { status: next, since: now, version: current.version + 1 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result) return NextResponse.json({ error: "Estado actualizado o transición no válida. Recarga tu jornada." }, { status: 409 });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) return NextResponse.json({ error: "Fichaje concurrente. Recarga tu jornada." }, { status: 409 });
    console.error("[attendance]", error);
    return NextResponse.json({ error: "No se pudo registrar el fichaje" }, { status: 500 });
  }
}
