import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { denyUnlessArea, getSessionFromRequest } from "@/app/lib/auth";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { prisma } from "@/app/lib/prisma";
import { addDays, startOfDayIn, tenantTimeZone } from "@/app/lib/time";

const PAGE_SIZE = 20;
const select = {
  id: true, storeId: true, registerId: true, register: { select: { name: true } }, openedAt: true, closedAt: true,
  openedByName: true, closedByName: true, openingFloatCents: true, openingDenominations: true,
  expectedCashCents: true, countedCashCents: true, differenceCents: true, summary: true, notes: true, reopenedFromId: true,
  shifts: { orderBy: { number: "asc" }, omit: { sessionId: true } },
} satisfies Prisma.CashSessionSelect;

function cell(value: unknown) {
  const text = value instanceof Date ? value.toISOString() : String(value ?? "");
  // Evita que las hojas de cálculo ejecuten fórmulas introducidas en nombres o notas.
  return `"${(typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, settings: true } });
  if (!tenant || (session.role !== "SUPERADMIN" && session.tenantId !== tenant.id)) return NextResponse.json({ error: "Restaurante no autorizado" }, { status: 403 });
  const denied = denyUnlessArea(session, "caja");
  if (denied) return denied;
  if (!session.seesTakings) return NextResponse.json({ error: "No tienes permiso para consultar el histórico" }, { status: 403 });

  const q = req.nextUrl.searchParams;
  const storeId = q.get("store") || session.storeId;
  if (session.storeId && storeId !== session.storeId) return NextResponse.json({ error: "Local no autorizado" }, { status: 403 });
  const stores = await prisma.store.findMany({ where: { tenantId: tenant.id, ...(session.storeId && { id: session.storeId }) }, select: { id: true, name: true } });
  if (storeId && !stores.some((store) => store.id === storeId)) return NextResponse.json({ error: "Local no autorizado" }, { status: 403 });
  const storeNames = new Map(stores.map((store) => [store.id, store.name]));
  const registerId = q.get("register");
  const from = q.get("from");
  const to = q.get("to");
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if ((from && !date.test(from)) || (to && !date.test(to)) || (from && to && from > to)) return NextResponse.json({ error: "Revisa el intervalo de fechas" }, { status: 400 });
  const timezone = tenantTimeZone(tenant.settings);
  const employee = q.get("employee");
  const collected = employee ? await prisma.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT sale."cashSessionId" AS id
    FROM "EmployeeOperation" log
    JOIN "Order" sale ON sale.id = log."targetId" AND sale."tenantId" = log."tenantId"
    WHERE log."tenantId" = ${tenant.id} AND log."employeeId" = ${employee} AND log.action = 'ORDER_COLLECT'
      AND sale."cashSessionId" IS NOT NULL
  ` : [];

  const where: Prisma.CashSessionWhereInput = {
    tenantId: tenant.id, ...(storeId && { storeId }),
    ...(registerId && { registerId: registerId === "main" ? null : registerId }),
    closedAt: { not: null, ...(from && { gte: startOfDayIn(timezone, from) }), ...(to && { lt: startOfDayIn(timezone, addDays(to, 1)) }) },
    ...(employee && { OR: [{ openedByUserId: employee }, { closedByUserId: employee }, { shifts: { some: { closedByUserId: employee } } }, { movements: { some: { userId: employee } } }, { refunds: { some: { userId: employee } } }, { id: { in: collected.map((row) => row.id) } }] }),
  };
  const detail = q.get("session");
  if (detail) {
    const close = await prisma.cashSession.findFirst({
      where: { ...where, id: detail },
      select: { ...select,
        movements: { orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true, kind: true, amountCents: true, reason: true, userName: true, userId: true } },
        refunds: { orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true, orderId: true, userId: true, cashCents: true, otherCents: true, reason: true } },
      },
    });
    if (!close) return NextResponse.json({ error: "Jornada no encontrada" }, { status: 404 });
    const sales = await prisma.order.findMany({
      where: { tenantId: tenant.id, storeId: close.storeId, cashSessionId: close.id, paidAt: { not: null } },
      orderBy: { paidAt: "asc" },
      select: { id: true, paidAt: true, orderNumber: true, totalCents: true, paymentMethod: true, cashPartCents: true },
    });
    const operators = sales.length ? await prisma.employeeOperation.findMany({
      where: { tenantId: tenant.id, storeId: close.storeId, action: "ORDER_COLLECT", targetId: { in: sales.map((sale) => sale.id) } },
      select: { employeeId: true, targetId: true },
    }) : [];
    const collectorByOrder = new Map(operators.map((operator) => [operator.targetId, operator.employeeId]));
    const ids = [...new Set([...close.refunds.map((refund) => refund.userId), ...operators.map((operator) => operator.employeeId)])];
    const actors = ids.length ? await prisma.user.findMany({ where: { tenantId: tenant.id, id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(actors.map((actor) => [actor.id, actor.name]));
    return NextResponse.json({
      movements: close.movements,
      refunds: close.refunds.map((refund) => ({ ...refund, userName: names.get(refund.userId) ?? null })),
      collections: sales.map((sale) => ({
        id: sale.id, createdAt: sale.paidAt, reason: `Cobro del pedido #${sale.orderNumber ?? "—"}`, kind: "IN",
        amountCents: sale.totalCents, userName: names.get(collectorByOrder.get(sale.id) ?? "") ?? null,
      })),
      openingDenominations: close.openingDenominations,
      countedDenominations: close.shifts.at(-1)?.countedDenominations ?? null,
    });
  }

  const page = Math.max(1, Math.min(10000, Number.parseInt(q.get("page") ?? "1", 10) || 1));
  const orderBy = [{ closedAt: "desc" }, { id: "desc" }] satisfies Prisma.CashSessionOrderByWithRelationInput[];
  if (q.get("format") === "csv") {
    const limit = 2000;
    const rows = await prisma.cashSession.findMany({ where, orderBy, take: limit + 1, select: {
      id: true, storeId: true, register: { select: { name: true } }, openedAt: true, closedAt: true, openingFloatCents: true,
      closedByName: true, expectedCashCents: true, countedCashCents: true, differenceCents: true, notes: true, summary: true,
    } });
    if (rows.length > limit) return NextResponse.json({ error: "Acota las fechas para exportar hasta 2000 jornadas." }, { status: 400 });
    const csv = [
      ["Jornada", "Local", "Caja", "Apertura UTC", "Cierre UTC", "Responsable", "Fondo (céntimos)", "Esperado (céntimos)", "Contado (céntimos)", "Descuadre (céntimos)", "Ventas en efectivo (céntimos)", "Datáfono (céntimos)", "Bizum (céntimos)", "Tarjeta online (céntimos)", "Entradas (céntimos)", "Salidas (céntimos)", "Devoluciones (céntimos)", "Observaciones"].map(cell).join(";"),
      ...rows.map((row) => {
        const summary = row.summary as { byPayment?: Record<string, number>; inCents?: number; outCents?: number; refundedCents?: number } | null;
        return [row.id, storeNames.get(row.storeId), row.register?.name ?? "Principal", row.openedAt, row.closedAt, row.closedByName,
          row.openingFloatCents, row.expectedCashCents, row.countedCashCents, row.differenceCents,
          summary?.byPayment?.CASH, summary?.byPayment?.CARD_TERMINAL, summary?.byPayment?.BIZUM, summary?.byPayment?.CARD,
          summary?.inCents, summary?.outCents, summary?.refundedCents, row.notes].map(cell).join(";");
      }),
    ].join("\r\n");
    await employeeOperation(session, tenant.id, storeId ?? null, "CASH_HISTORY_EXPORT");
    return new NextResponse("\uFEFF" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="jornadas-caja.csv"', "Cache-Control": "no-store" } });
  }

  const [rows, registers, employees] = await Promise.all([
    prisma.cashSession.findMany({ where, orderBy, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE + 1, select }),
    prisma.cashRegister.findMany({ where: { tenantId: tenant.id, storeId: { in: stores.map((store) => store.id) } }, select: { id: true, storeId: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { tenantId: tenant.id, ...(session.storeId && { OR: [{ storeId: session.storeId }, { storeId: null }] }) }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }),
  ]);
  return NextResponse.json({ rows: rows.slice(0, PAGE_SIZE).map((row) => ({ ...row, storeName: storeNames.get(row.storeId), registerName: row.register?.name ?? "Principal" })),
    page, hasMore: rows.length > PAGE_SIZE, stores, registers, employees: employees.map((user) => ({ id: user.id, name: user.name || user.email || "Empleado" })) },
    { headers: { "Cache-Control": "no-store" } });
}
