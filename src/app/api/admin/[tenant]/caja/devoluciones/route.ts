import { after, NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest, denyUnlessArea } from "@/app/lib/auth";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { requestIdOf } from "@/app/lib/idempotency";
import { prisma } from "@/app/lib/prisma";
import { accessOf } from "@/app/lib/roles";
import { lockCashStore, cashScope } from "@/app/lib/cashRegister";
import { queueInvoiceSubmission, readVerifactu, rectifyCashRefund, VerifactuError } from "@/app/lib/verifactu";

const response = (error: string, status: number) => NextResponse.json({ error }, { status });
const money = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 10_000_000;

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const session = await getSessionFromRequest(req);
  if (!session) return response("No autorizado", 401);
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, settings: true } });
  if (!tenant || (session.role !== "SUPERADMIN" && session.tenantId !== tenant.id)) return response("Restaurante no autorizado", 403);
  const denied = denyUnlessArea(session, "caja");
  if (denied) return denied;
  if (!accessOf(session).refunds) return response("No tienes permiso para realizar devoluciones", 403);
  const b = await req.json().catch(() => null);
  const requestId = requestIdOf(b?.requestId);
  const reason = typeof b?.reason === "string" ? b.reason.trim().slice(0, 160) : "";
  const { cashCents, otherCents } = b ?? {};
  if (!requestId || !reason || !money(cashCents) || !money(otherCents) || cashCents + otherCents === 0 || typeof b.orderId !== "string" || typeof b.sessionId !== "string") {
    return response("Indica el importe y el motivo de la devolución", 400);
  }

  const result = await prisma.$transaction(async (tx) => {
    const cash = await tx.cashSession.findFirst({ where: { id: b.sessionId, tenantId: tenant.id, ...(session.storeId && { storeId: session.storeId }) } });
    if (!cash) return { error: "Caja no autorizada", status: 403 };
    await lockCashStore(tx, cash.storeId);
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${b.orderId} AND "tenantId" = ${tenant.id} AND "storeId" = ${cash.storeId} FOR NO KEY UPDATE`;
    const previous = await tx.cashRefund.findUnique({ where: { tenantId_requestId: { tenantId: tenant.id, requestId } } });
    if (previous) {
      if (previous.userId !== session.userId || previous.orderId !== b.orderId || previous.sessionId !== cash.id ||
          previous.cashCents !== cashCents || previous.otherCents !== otherCents || previous.reason !== reason) {
        return { error: "La solicitud ya corresponde a otra devolución", status: 409 };
      }
      return { id: previous.id, invoice: await tx.invoice.findUnique({ where: { cashRefundId: previous.id } }) };
    }
    if (!await tx.cashSession.findFirst({ where: { id: cash.id, closedAt: null } })) return { error: "Abre una caja antes de registrar la devolución", status: 409 };
    const order = await tx.order.findFirst({
      where: { id: b.orderId, tenantId: tenant.id, storeId: cash.storeId },
      include: { invoices: { select: { id: true, invoiceType: true } } },
    });
    if (!order || order.status === "CANCELLED" || order.paymentStatus !== "PAID" ||
        order.paymentProvider || order.giftCardCents || !["CASH", "CARD_TERMINAL", "BIZUM"].includes(order.paymentMethod)) {
      return { error: "Este cobro no admite una devolución presencial desde Caja", status: 409 };
    }
    const returned = await tx.cashRefund.aggregate({ where: { orderId: order.id }, _sum: { cashCents: true, otherCents: true } });
    const originalCash = order.paymentMethod === "CASH" ? order.totalCents : order.cashPartCents;
    const remainingCash = originalCash - (returned._sum.cashCents ?? 0);
    const remainingOther = order.totalCents - originalCash - (returned._sum.otherCents ?? 0);
    if (cashCents > remainingCash || otherCents > remainingOther) return { error: "El importe supera lo pendiente de devolver por esa forma de pago", status: 409 };
    const full = cashCents === remainingCash && otherCents === remainingOther;
    const fiscal = order.invoices.length > 0 || readVerifactu(tenant.settings).enabled;
    if (fiscal && order.tipCents) return { error: "Separa la devolución de la propina antes de rectificar este pedido", status: 409 };
    const refund = await tx.cashRefund.create({ data: {
      tenantId: tenant.id, storeId: cash.storeId, sessionId: cash.id, orderId: order.id, userId: session.userId,
      requestId, cashCents, otherCents, method: order.paymentMethod, reason, createdAt: new Date(),
    } });
    if (full) {
      const paidAt = order.paidAt ?? order.createdAt;
      const original = order.cashSessionId ? null : await tx.cashSession.findFirst({
        where: { ...cashScope(tenant.id, cash.storeId, null), openedAt: { lte: paidAt }, OR: [{ closedAt: null }, { closedAt: { gt: paidAt } }] },
        orderBy: { openedAt: "desc" }, select: { id: true },
      });
      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "REFUNDED", cashSessionId: order.cashSessionId ?? original?.id } });
    }
    await employeeOperation(session, tenant.id, cash.storeId, "ORDER_REFUND", refund.id, tx);
    const invoice = await rectifyCashRefund(tx, { id: order.id, tenantId: tenant.id, storeId: cash.storeId, tenant }, refund.id, cashCents + otherCents);
    return { id: refund.id, invoice };
  }).catch((error: unknown) => {
    if (error instanceof VerifactuError) return { error: error.message, status: 409 };
    throw error;
  });
  if ("error" in result) return response(result.error ?? "Devolución no disponible", result.status ?? 409);
  const { id, invoice } = result;
  if (invoice) after(() => queueInvoiceSubmission(invoice));
  return NextResponse.json({ id, invoiceNumber: invoice?.numSerie ?? null });
}
