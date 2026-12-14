import type { Order, Prisma } from "@prisma/client";
import { accessOf, puestoOf } from "@/app/lib/roles";

export const VOID_TERMINAL_PAYMENT = "ORDER_VOID_TERMINAL_PAYMENT";

export const voidTerminalPaymentEnabled = (tenantSlug: string) =>
  Boolean(tenantSlug) && process.env.NORAPP_VOID_TERMINAL_PAYMENT_TENANT === tenantSlug;

export function canVoidTerminalPayment(user: Parameters<typeof accessOf>[0]) {
  const role = puestoOf(user);
  const permissions = accessOf(user);
  return (role === "GERENTE" || role === "ENCARGADO") && permissions.anular && permissions.refunds;
}

export function isUnsplitTerminalTablePayment(order: Pick<Order,
  "source" | "status" | "paymentStatus" | "paymentMethod" | "paymentProvider" |
  "paymentRef" | "stripePaymentIntentId" | "totalCents" | "cashPartCents" |
  "cashTenderedCents" | "giftCardId" | "giftCardCents" | "tipCents" | "tableId" |
  "orderNumber" | "cashSessionId" | "paidAt" | "notes" | "collaboratorId" |
  "couponId" | "loyaltyReward" | "promotionId" | "tablePromotionLocked"
>) {
  return order.source === "TABLE" && order.status === "DELIVERED" &&
    order.paymentStatus === "PAID" && order.paymentMethod === "CARD_TERMINAL" &&
    !order.paymentProvider && !order.paymentRef && !order.stripePaymentIntentId &&
    order.totalCents > 0 && order.cashPartCents === 0 && !order.cashTenderedCents &&
    !order.giftCardId && !order.giftCardCents && !order.tipCents &&
    !order.collaboratorId && !order.couponId && !order.loyaltyReward && !order.promotionId &&
    !order.tablePromotionLocked && Boolean(order.tableId && order.orderNumber && order.cashSessionId && order.paidAt) &&
    !order.notes?.startsWith("Parte de la cuenta nº ");
}

type Scope = { tenantId: string; storeId?: string | null; userId: string };
export async function voidTerminalPaymentInTransaction(
  tx: Prisma.TransactionClient, scope: Scope, input: { orderId: string; storeId: string; sessionId: string; reason: string },
  fiscalEnabled: (settings: unknown) => boolean, lockStore: (tx: Prisma.TransactionClient, id: string) => Promise<void>,
) {
  if (scope.storeId && scope.storeId !== input.storeId) return { error: "Local no autorizado", status: 403 } as const;
  const target = { id: input.orderId, tenantId: scope.tenantId, storeId: input.storeId };
  await lockStore(tx, input.storeId);
  const order = await tx.order.findFirst({ where: target });
  if (!order) return { error: "Pedido no encontrado", status: 404 } as const;

  const auditScope = { tenantId: scope.tenantId, storeId: order.storeId, action: VOID_TERMINAL_PAYMENT, targetId: order.id };
  if (order.status === "CANCELLED" && await tx.employeeOperation.findFirst({ where: auditScope, select: { id: true } })) return { ok: true } as const;

  if (!isUnsplitTerminalTablePayment(order) || order.cashSessionId !== input.sessionId || !order.paidAt) {
    return { error: "El ticket ya no admite esta anulación o pertenece a otra caja", status: 409 } as const;
  }
  const session = await tx.cashSession.findFirst({
    where: { id: input.sessionId, tenantId: scope.tenantId, storeId: order.storeId, closedAt: null },
    include: { shifts: { orderBy: { number: "desc" }, take: 1 } },
  });
  const start = session?.shifts[0]?.endedAt ?? session?.openedAt;
  if (!start || order.paidAt < start) return { error: "La caja o el turno del ticket ya está cerrado", status: 409 } as const;

  const [tenant, invoice, refund, part] = await Promise.all([
    tx.tenant.findUnique({ where: { id: scope.tenantId }, select: { settings: true } }),
    tx.invoice.findFirst({ where: { orderId: order.id }, select: { id: true } }),
    tx.cashRefund.findFirst({ where: { orderId: order.id }, select: { id: true } }),
    tx.order.findFirst({ where: { tenantId: scope.tenantId, storeId: order.storeId, tableId: order.tableId,
      notes: `Parte de la cuenta nº ${order.orderNumber}` }, select: { id: true } }),
  ]);
  if (!tenant || fiscalEnabled(tenant.settings) || invoice) return { error: "Revisa este ticket con Facturación antes de corregirlo", status: 409 } as const;
  if (refund || part) return { error: "Este ticket tiene devoluciones o pagos por separado y requiere revisión", status: 409 } as const;

  const oldPaidAt = order.paidAt.toISOString();
  const changed = await tx.order.updateMany({
    where: { ...target, status: "DELIVERED", paymentStatus: "PAID", paymentMethod: "CARD_TERMINAL",
      paidAt: order.paidAt, cashSessionId: input.sessionId, totalCents: order.totalCents },
    data: { status: "CANCELLED", cancelledBy: "RESTAURANT", cancelReason: "MISTAKE", paymentStatus: "UNPAID", paidAt: null },
  });
  if (!changed.count) return { error: "El ticket cambió. Vuelve a abrirlo", status: 409 } as const;
  // No se llama a cancelOrder: no hubo dinero que devolver. No se toca el stock
  // (el consumo en cocina no se puede inferir) ni se crea un movimiento de caja.
  await tx.employeeOperation.create({ data: {
    ...auditScope, employeeId: scope.userId,
    details: { reason: input.reason, recordedCents: order.totalCents, oldPaymentMethod: order.paymentMethod,
      oldPaidAt, cashSessionId: input.sessionId },
  } });
  return { ok: true } as const;
}
