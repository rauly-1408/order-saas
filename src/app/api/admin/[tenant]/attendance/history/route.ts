import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/app/lib/auth";
import { canManageTenant } from "@/app/lib/roles";
import { attendanceLabels, attendanceTimeline, type AttendancePoint } from "@/app/lib/attendance";
import { isAttendanceOrigin, shiftHistories, shiftHistory } from "@/app/lib/attendanceHistory";
import { addDays, daysBetween, localParts, startOfDayIn } from "@/app/lib/time";
import { prisma } from "@/app/lib/prisma";

const zone = "Europe/Madrid";
const errors = (error: string, status: number) => NextResponse.json({ error }, { status });
const dateOK = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const csv = (value: unknown) => {
  const s = String(value ?? "");
  return '"' + (typeof value === "string" && /^(\s*[=+@-]|[\t\r\n])/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"';
};
const fmt = (value: string) => new Intl.DateTimeFormat("es-ES", { dateStyle: "short", timeStyle: "medium", timeZone: zone }).format(new Date(value));

type Context = { params: Promise<{ tenant: string }> };
async function auth(req: NextRequest, context: Context) {
  const session = await getSessionFromRequest(req);
  const { tenant: slug } = await context.params;
  const tenant = session?.tenantId ? await prisma.tenant.findFirst({ where: { id: session.tenantId, slug }, select: { id: true, name: true } }) : null;
  return session && tenant ? { session, tenant, manager: canManageTenant(session.role) } : null;
}

export async function GET(req: NextRequest, context: Context) {
  const actor = await auth(req, context);
  if (!actor) return errors("No autorizado", 403);
  const { session, tenant, manager } = actor;
  const q = req.nextUrl.searchParams;
  const today = localParts(new Date(), zone).ymd;
  const from = q.get("from") ?? addDays(today, -6);
  const to = q.get("to") ?? today;
  if (!dateOK(from) || !dateOK(to) || from > to || daysBetween(from, to) > 365) return errors("Selecciona un intervalo válido de hasta un año", 400);
  const personal = !manager || q.get("personal") === "1";
  const user = personal ? session.userId : q.get("employee");
  const store = session.storeId || (!personal && q.get("store")) || undefined;
  if (session.storeId && q.has("store") && q.get("store") !== session.storeId) return errors("Local no autorizado", 403);
  const position = !personal ? q.get("position") : null;
  const [employees, stores] = await Promise.all([
    prisma.user.findMany({ where: { tenantId: tenant.id, ...(personal && { id: session.userId }), ...(!personal && session.storeId && { OR: [{ storeId: session.storeId }, { storeId: null }] }) }, select: { id: true, name: true, position: true, role: true } }),
    prisma.store.findMany({ where: { tenantId: tenant.id, ...(session.storeId && { id: session.storeId }) }, select: { id: true, name: true } }),
  ]);
  if (store && !stores.some(s => s.id === store)) return errors("Local no autorizado", 403);
  const eligible = employees.filter(e => (!user || user === e.id) && (!position || (e.position ?? (e.role === "TENANT_ADMIN" ? "GERENTE" : "CAJA")) === position));
  const names = new Map(eligible.map(e => [e.id, e.name ?? "Empleado"]));
  const locations = new Map(stores.map(s => [s.id, s.name]));
  const page = Math.max(1, Math.min(10000, Number.parseInt(q.get("page") ?? "1", 10) || 1));
  const exporting = q.get("format") === "csv" || q.get("format") === "print";
  const lower = startOfDayIn(zone, from);
  const upper = startOfDayIn(zone, addDays(to, 1));
  const starts = !eligible.length ? [] : await prisma.$queryRaw<{ id: string; userId: string; storeId: string | null; occurredAt: Date }[]>`
    SELECT s.id, s."userId", s."storeId", s."occurredAt" FROM "AttendanceEvent" s
    LEFT JOIN LATERAL (
      SELECT (c.corrected->0->>'occurredAt')::timestamptz AT TIME ZONE 'UTC' AS entry
      FROM "AttendanceCorrection" c
      WHERE c."tenantId" = s."tenantId" AND c."userId" = s."userId" AND c."shiftId" = s.id
      ORDER BY c."createdAt" DESC, c.id DESC LIMIT 1
    ) revision ON true
    WHERE s."tenantId" = ${tenant.id} AND s.action = 'CLOCK_IN'
      AND s."userId" IN (${Prisma.join(eligible.map(e => e.id))})
      ${store ? Prisma.sql`AND s."storeId" = ${store}` : Prisma.empty}
      AND COALESCE(revision.entry, s."occurredAt") >= ${lower}
      AND COALESCE(revision.entry, s."occurredAt") < ${upper}
    ORDER BY COALESCE(revision.entry, s."occurredAt") DESC, s.id DESC LIMIT 4001
  `;
  const total = starts.length;
  if (total > 4000) return errors("Acota el periodo para consultar hasta 4000 jornadas", 400);
  const now = Date.now();
  const histories = await shiftHistories(tenant.id, starts.map(start => start.id));
  const rows = starts.flatMap(start => {
    const history = histories.get(start.id);
    if (!history) return [];
    const { events, audit } = history;
    const figures = attendanceTimeline(events, now);
    const open = figures?.status !== "OFF_SHIFT";
    return [{ id: start.id, employee: names.get(start.userId), store: locations.get(start.storeId ?? "") ?? "Sin local",
      events, audit, status: !figures ? "Incidencia" : open ? "Abierta" : "Cerrada",
      incident: !figures || (open && now - start.occurredAt.getTime() > 16 * 3_600_000),
      work: figures?.work ?? 0, breaks: figures?.breaks ?? 0, presence: figures?.presence ?? 0 }];
  });
  const summary = { work: 0, breaks: 0, incomplete: 0, incidents: 0, total };
  const byEmployee: Record<string, number> = Object.create(null);
  const byStore: Record<string, number> = Object.create(null);
  const byDay: Record<string, number> = Object.create(null);
  const byWeek: Record<string, number> = Object.create(null);
  const byMonth: Record<string, number> = Object.create(null);
  for (const row of rows) {
    summary.work += row.work; summary.breaks += row.breaks;
    if (row.status !== "Cerrada") summary.incomplete++;
    if (row.incident) summary.incidents++;
    const employee = row.employee ?? "Empleado";
    byEmployee[employee] = (byEmployee[employee] ?? 0) + row.work;
    byStore[row.store] = (byStore[row.store] ?? 0) + row.work;
    const local = localParts(new Date(row.events[0].occurredAt), zone);
    const week = addDays(local.ymd, 1 - local.isoWeekday);
    const month = local.ymd.slice(0, 7);
    byDay[local.ymd] = (byDay[local.ymd] ?? 0) + row.work;
    byWeek[week] = (byWeek[week] ?? 0) + row.work;
    byMonth[month] = (byMonth[month] ?? 0) + row.work;
  }
  if (q.get("format") === "csv") {
    const heading = ["Restaurante", "Empleado", "Local", "Desde", "Hasta", "Eventos (Madrid)", "Presencia (segundos)", "Efectivo (segundos)", "Pausas (segundos)", "Estado", "Incidencia", "Correcciones"];
    const data = rows.map(row => [tenant.name, row.employee, row.store, from, to,
      row.events.map(e => `${attendanceLabels[e.action]} ${fmt(e.occurredAt)}`).join(" | "),
      row.presence / 1000, row.work / 1000, row.breaks / 1000, row.status, row.incident ? "Sí" : "",
      row.audit.map(a => `${fmt(a.createdAt.toISOString())} · ${a.actorId} · ${a.reason} · Antes: ${JSON.stringify(a.previous)} · Después: ${JSON.stringify(a.corrected)}`).join(" | ")]);
    return new NextResponse("\uFEFF" + [heading, ...data].map(row => row.map(csv).join(";")).join("\r\n"), { headers: {
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="control-horario.csv"', "Cache-Control": "no-store",
    } });
  }
  return NextResponse.json({ restaurant: tenant.name, from, to, rows: exporting ? rows : rows.slice((page - 1) * 20, page * 20),
    total, page, summary, employees, stores, byEmployee, byStore, byDay, byWeek, byMonth, serverNow: new Date() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, context: Context) {
  const actor = await auth(req, context);
  if (!actor?.manager || !isAttendanceOrigin(req)) return errors("No autorizado", 403);
  const body = await req.json().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!reason || (typeof body.shiftId !== "string" && typeof body.employeeId !== "string") || !Array.isArray(body.events) || !body.events.length || body.events.length > 100 ||
      body.events.some((event: AttendancePoint) => !event || !Object.hasOwn(attendanceLabels, event.action) ||
        typeof event.occurredAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(event.occurredAt))) return errors("Indica un motivo y eventos válidos en UTC", 400);
  const events: AttendancePoint[] = body.events.map((e: AttendancePoint) => ({ action: e.action, occurredAt: e.occurredAt }));
  const result = await prisma.$transaction(async tx => {
    if (typeof body.shiftId !== "string") {
      const employee = await tx.user.findFirst({ where: { id: body.employeeId, tenantId: actor.tenant.id }, select: { id: true, storeId: true } });
      const storeId = typeof body.storeId === "string" ? body.storeId : employee?.storeId;
      if (!employee || !storeId || (actor.session.storeId && (actor.session.storeId !== storeId || (employee.storeId && employee.storeId !== actor.session.storeId))) ||
          !await tx.store.findFirst({ where: { id: storeId, tenantId: actor.tenant.id } })) return 404;
      const now = new Date();
      const totals = attendanceTimeline(events, now.getTime());
      if (totals?.status !== "OFF_SHIFT" || events.at(-1)?.action !== "CLOCK_OUT") return 400;
      const key = { tenantId: actor.tenant.id, userId: employee.id };
      const entry = new Date(events[0].occurredAt);
      const exit = new Date(events.at(-1)!.occurredAt);
      const earlier = await tx.attendanceEvent.findFirst({ where: { ...key, action: "CLOCK_IN", occurredAt: { lte: entry } }, orderBy: { occurredAt: "desc" } });
      const later = await tx.attendanceEvent.findFirst({ where: { ...key, action: "CLOCK_IN", occurredAt: { gt: entry } }, orderBy: { occurredAt: "asc" } });
      const previous = earlier ? (await shiftHistory(earlier, tx)).events.at(-1) : null;
      const next = later ? (await shiftHistory(later, tx)).events[0] : null;
      if ((previous && (previous.action !== "CLOCK_OUT" || Date.parse(previous.occurredAt) > entry.getTime())) ||
          (next && Date.parse(next.occurredAt) < exit.getTime())) return 400;
      const state = await tx.attendanceState.upsert({ where: { tenantId_userId: key }, create: key, update: {} });
      if (!later && state.status !== "OFF_SHIFT") return 409;
      await tx.attendanceState.update({ where: { tenantId_userId: key }, data: { version: { increment: 1 }, ...(!later && { since: exit }) } });
      const start = await tx.attendanceEvent.create({ data: { ...key, action: "CLOCK_IN", storeId, occurredAt: entry, recordedBy: actor.session.userId } });
      await tx.attendanceCorrection.create({ data: { ...key, shiftId: start.id, actorId: actor.session.userId, reason, previous: [], corrected: events, createdAt: now } });
      return 200;
    }

    const start = await tx.attendanceEvent.findFirst({ where: { id: body.shiftId, tenantId: actor.tenant.id, action: "CLOCK_IN", ...(actor.session.storeId && { storeId: actor.session.storeId }) } });
    if (!start) return 404;
    const previous = await shiftHistory(start, tx);
    if ((previous.audit[0]?.id ?? null) !== body.revision || JSON.stringify(previous.events) !== JSON.stringify(body.previous)) return 409;
    const now = new Date();
    const totals = attendanceTimeline(events, now.getTime());
    if (!totals || (previous.events.at(-1)?.action === "CLOCK_OUT" && totals.status !== "OFF_SHIFT")) return 400;
    const key = { tenantId: start.tenantId, userId: start.userId };
    const earlier = await tx.attendanceEvent.findFirst({ where: { ...key, action: "CLOCK_IN", occurredAt: { lt: start.occurredAt } }, orderBy: { occurredAt: "desc" } });
    const priorEnd = earlier ? (await shiftHistory(earlier, tx)).events.at(-1)?.occurredAt : undefined;
    const nextStart = previous.next ? (await shiftHistory({ ...previous.next, ...key }, tx)).events[0].occurredAt : undefined;
    if ((priorEnd && Date.parse(events[0].occurredAt) < Date.parse(priorEnd)) ||
      (nextStart && (totals.status !== "OFF_SHIFT" || Date.parse(events.at(-1)!.occurredAt) > Date.parse(nextStart)))) return 400;
    if (!previous.next) {
      const version = await tx.attendanceState.findUnique({ where: { tenantId_userId: key } });
      if (!version) return 409;
      const update = await tx.attendanceState.updateMany({ where: { ...key, version: version.version }, data: {
        status: totals.status, since: new Date(events.at(-1)!.occurredAt), version: { increment: 1 },
      } });
      if (!update.count) return 409;
    }
    await tx.attendanceCorrection.create({ data: { ...key, shiftId: start.id, actorId: actor.session.userId, reason, previous: previous.events, corrected: events, createdAt: now } });
    return 200;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) return 409;
    throw error;
  });
  return result === 200 ? NextResponse.json({ ok: true }) : errors(result === 409 ? "La jornada cambió. Actualiza el historial." : result === 404 ? "Jornada no encontrada" : "Eventos incompatibles o solapados", result);
}
