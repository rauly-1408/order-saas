import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { AttendancePoint } from "./attendance";

type Db = Prisma.TransactionClient;
export const eventOrder = [{ occurredAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.AttendanceEventOrderByWithRelationInput[];
type Event = { id: string; action: string; occurredAt: Date; createdAt: Date };
const point = (e: Event): AttendancePoint => ({ action: e.action as AttendancePoint["action"], occurredAt: e.occurredAt.toISOString() });
export async function shiftHistory(start: Event & { tenantId: string; userId: string }, db: Db = prisma) {
  const key = { tenantId: start.tenantId, userId: start.userId };
  const following = (e: Event): Prisma.AttendanceEventWhereInput => ({ OR: [
    { occurredAt: { gt: e.occurredAt } },
    { occurredAt: e.occurredAt, createdAt: { gt: e.createdAt } },
    { occurredAt: e.occurredAt, createdAt: e.createdAt, id: { gt: e.id } },
  ] });
  const next = await db.attendanceEvent.findFirst({ where: { ...key, action: "CLOCK_IN", ...following(start) }, orderBy: eventOrder });
  const audit = await db.attendanceCorrection.findMany({ where: { ...key, shiftId: start.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const last = audit[0];
  const subsequent = await db.attendanceEvent.findMany({
    where: { ...key, AND: [following(start), ...(next ? [{ NOT: { OR: [{ id: next.id }, following(next)] } }] : []), ...(last ? [{ createdAt: { gt: last.createdAt } }] : [])] },
    orderBy: eventOrder,
  });
  const events = last ? [...last.corrected as AttendancePoint[], ...subsequent.map(point)] : [point(start), ...subsequent.map(point)];
  return { events, audit, next };
}

// Una consulta para los informes y el listado de Equipo. Acota el trabajo
// por las entradas que autorizó la ruta y usa el índice por empleado e instante.
export async function shiftHistories(tenantId: string, ids: string[]) {
  if (!ids.length) return new Map<string, Awaited<ReturnType<typeof shiftHistory>>>();
  type Revision = Awaited<ReturnType<typeof shiftHistory>>["audit"][number];
  const rows = await prisma.$queryRaw<{ id: string; events: AttendancePoint[]; audit: Revision[] }[]>`
    SELECT s.id, (
      CASE WHEN revision.id IS NULL
        THEN jsonb_build_array(jsonb_build_object('action', s.action, 'occurredAt', to_char(s."occurredAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
        ELSE revision.corrected END
    ) || COALESCE(following.events, '[]'::jsonb) AS events, COALESCE(revision.audit, '[]'::jsonb) AS audit
    FROM "AttendanceEvent" s
    LEFT JOIN LATERAL (
      SELECT e.id, e."occurredAt", e."createdAt" FROM "AttendanceEvent" e
      WHERE e."tenantId" = s."tenantId" AND e."userId" = s."userId" AND e.action = 'CLOCK_IN'
        AND (e."occurredAt", e."createdAt", e.id) > (s."occurredAt", s."createdAt", s.id)
      ORDER BY e."occurredAt", e."createdAt", e.id LIMIT 1
    ) next ON true
    LEFT JOIN LATERAL (
      SELECT c.id, c.corrected, c."createdAt",
        (SELECT jsonb_agg(to_jsonb(a) ORDER BY a."createdAt" DESC, a.id DESC)
          FROM "AttendanceCorrection" a WHERE a."tenantId" = s."tenantId" AND a."userId" = s."userId" AND a."shiftId" = s.id) AS audit
      FROM "AttendanceCorrection" c
      WHERE c."tenantId" = s."tenantId" AND c."userId" = s."userId" AND c."shiftId" = s.id
      ORDER BY c."createdAt" DESC, c.id DESC LIMIT 1
    ) revision ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('action', e.action, 'occurredAt', to_char(e."occurredAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        ORDER BY e."occurredAt", e."createdAt", e.id) AS events
      FROM "AttendanceEvent" e
      WHERE e."tenantId" = s."tenantId" AND e."userId" = s."userId"
        AND (e."occurredAt", e."createdAt", e.id) > (s."occurredAt", s."createdAt", s.id)
        AND (next.id IS NULL OR (e."occurredAt", e."createdAt", e.id) < (next."occurredAt", next."createdAt", next.id))
        AND (revision.id IS NULL OR e."createdAt" > revision."createdAt")
    ) following ON true
    WHERE s."tenantId" = ${tenantId} AND s.action = 'CLOCK_IN' AND s.id IN (${Prisma.join(ids)})
  `;
  return new Map(rows.map(row => [row.id, { events: row.events, next: null, audit: row.audit.map(a => ({ ...a, createdAt: new Date(String(a.createdAt) + "Z") })) }]));
}

export function isAttendanceOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin || !URL.canParse(origin)) return false;
  const parsed = new URL(origin);
  return (parsed.protocol === "https:" || parsed.protocol === "http:") &&
    parsed.host === req.headers.get("host");
}
