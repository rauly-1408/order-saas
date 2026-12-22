import { NextRequest, NextResponse, after } from "next/server";
import { readUberSandboxConfig, UBER_SANDBOX_STORE } from "@/app/lib/uberSandboxConfig";
import { syncSandboxOrder, SandboxOrderError } from "@/app/lib/uberSandboxOrderStatus";
import type { OrderStatus, PaymentMethod } from "@prisma/client";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { CashClosedError, cashSessionForPayment } from "@/app/lib/cashRegister";
import { prisma } from "@/app/lib/prisma";
import { getSessionFromRequest } from "@/app/lib/auth";
import { STATION_STATUSES, accessOf, canCancelOrder } from "@/app/lib/roles";
import { courierAccount, requestCourier, toPublicCourier } from "@/app/lib/couriers";
import { cancelOrder, RefundPermissionError } from "@/app/lib/cancelOrder";
import { issueInvoiceSafe, queueInvoiceSubmission, rectifyCashRefund, VerifactuError } from "@/app/lib/verifactu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Flujo del panel: Aceptar lleva directo a PREPARING (ACCEPTED se mantiene solo
// por compatibilidad con pedidos antiguos). DELIVERING solo aplica a delivery.
const VALID_TRANSITIONS: Record<string, string[]> = {
      CREATED:    ["PREPARING", "ACCEPTED", "CANCELLED"],
      ACCEPTED:   ["PREPARING", "CANCELLED"],
      PREPARING:  ["READY", "CANCELLED"],
      READY:      ["DELIVERING", "DELIVERED", "CANCELLED"], // cancelar en Listos: el cliente no ha venido a recoger
      DELIVERING: ["DELIVERED"],
      DELIVERED:  [],
      CANCELLED:  [],
};

export async function PATCH(req: NextRequest) {
      try {
              const url = new URL(req.url);
              const segments = url.pathname.split("/");
              // pathname: /api/orders/status/[orderId]
        const orderId = segments[segments.length - 1];

        // paidWith: cómo ha pagado el cliente un pedido «al recoger / al entregar».
        // Va con status DELIVERED (se cobra al entregar) o solo, para apuntar el
        // cobro de un pedido ya entregado que se quedó sin registrar.
        const body = (await req.json().catch(() => ({}))) as { status?: unknown; paidWith?: unknown };
        const newStatus = body.status;
        const paidWith = (["CASH", "CARD_TERMINAL", "BIZUM"] as const).find((m) => m === body.paidWith) ?? null;
        if (typeof newStatus !== "string" && !paidWith) {
          return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
        }

        const order = await prisma.order.findUnique({ where: { id: orderId } });
              if (!order) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });

        // Solo el dueño autenticado del tenant del pedido (o SUPERADMIN) puede cambiar su estado.
        const session = await getSessionFromRequest(req);
        if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
        if (session.role !== "SUPERADMIN" && session.tenantId !== order.tenantId) {
          return NextResponse.json({ error: "Prohibido" }, { status: 403 });
        }
        // Empleado limitado a un local: solo los pedidos de ese local.
        if (session.storeId && session.storeId !== order.storeId) {
          return NextResponse.json({ error: "Este pedido es de otro local" }, { status: 403 });
        }

        // Cada puesto, lo suyo: cocina y barra solo preparan; cobrar y cancelar,
        // quien tenga permiso (lib/roles.ts).
        const access = accessOf(session);
        if (paidWith && !access.cobrar) return NextResponse.json({ error: "Tu puesto no puede cobrar: avisa a la caja" }, { status: 403 });
        if (access.station && !(paidWith && access.cobrar) && !(newStatus === "CANCELLED" && canCancelOrder(session)) && (typeof newStatus !== "string" || !STATION_STATUSES.includes(newStatus))) {
          return NextResponse.json({ error: "Desde cocina o barra solo se marca preparando o listo" }, { status: 403 });
        }
        if (newStatus === "CANCELLED" && !canCancelOrder(session)) return NextResponse.json({ error: "Tu puesto no puede cancelar pedidos" }, { status: 403 });

        // Una mesa abierta se cobra, se mueve o se cierra desde Mesas.
        if (order.status === "OPEN") return NextResponse.json({ error: "Esta cuenta es de una mesa: se gestiona desde Mesas" }, { status: 400 });

        // Sandbox de Uber: confirmar primero el estado/acción remota; nunca cobrar,
        // imprimir, lanzar reparto ni generar rectificativas para pedidos simulados.
        if (order.source === "UBER_EATS" && order.storeId === UBER_SANDBOX_STORE) {
          const config = readUberSandboxConfig();
          const testStore = config && await prisma.store.findFirst({ where: { id: order.storeId, active: true, tenantId: order.tenantId, tenant: { slug: "norapp-sandbox" } }, select: { id: true } });
          if (!config || !testStore || !order.marketplaceOrderId || paidWith || typeof newStatus !== "string") return NextResponse.json({ error: "Operación no disponible fuera de Uber Sandbox" }, { status: 409 });
          if (newStatus === "UBER_SYNC" && !canCancelOrder(session)) return NextResponse.json({ error: "Solo encargado o gerente puede sincronizar" }, { status: 403 });
          if (newStatus !== "UBER_SYNC" && !(VALID_TRANSITIONS[order.status] ?? []).includes(newStatus)) return NextResponse.json({ error: "Transición no válida para este pedido" }, { status: 409 });
          try {
            const result = await syncSandboxOrder(config, order.marketplaceOrderId, order.status, newStatus);
            if (result.status !== order.status) {
              const changed = await prisma.$transaction(async tx => {
                const updated = await tx.order.updateMany({ where: { id: order.id, tenantId: order.tenantId, storeId: order.storeId, source: "UBER_EATS", status: order.status }, data: { status: result.status } });
                if (updated.count) await employeeOperation(session, order.tenantId, order.storeId, `ORDER_${result.status}`, order.id, tx);
                return updated.count === 1;
              });
              if (!changed) return NextResponse.json({ error: "El pedido cambió. Sincroniza con Uber antes de reintentar." }, { status: 409 });
            }
            return NextResponse.json({ orderId: order.id, status: result.status, courier: null, refundError: result.message ?? null });
          } catch (error) {
            if (error instanceof SandboxOrderError) return NextResponse.json({ error: error.message }, { status: error.status });
            return NextResponse.json({ error: "No se pudo confirmar el estado con Uber Sandbox" }, { status: 502 });
          }
        }
        if (newStatus === "UBER_SYNC") return NextResponse.json({ error: "Solo disponible para pedidos Uber Sandbox" }, { status: 404 });

        // Solo apuntar el cobro (sin cambiar de estado).
        if (typeof newStatus !== "string") {
          if (order.status === "CANCELLED") return NextResponse.json({ error: "El pedido está cancelado" }, { status: 400 });
          // Un pago online sin confirmar no se puede apuntar como cobrado en persona.
          if (order.status === "AWAITING_PAYMENT") return NextResponse.json({ error: "Este pedido está pendiente de pago online" }, { status: 400 });
          if (order.paymentStatus === "PAID") return NextResponse.json({ error: "El pedido ya está cobrado" }, { status: 400 });
          const changed = await prisma.$transaction(async (tx) => {
            const cash = order.storeId ? await cashSessionForPayment(tx, order.tenantId, order.storeId) : null;
            if (!cash) throw new CashClosedError();
            const result = await tx.order.updateMany({ where: { id: orderId, status: order.status, paymentStatus: order.paymentStatus }, data: { cashSessionId: cash.id, paymentStatus: "PAID", paymentMethod: paidWith as PaymentMethod, paidAt: new Date() } });
            if (result.count) await employeeOperation(session, order.tenantId, order.storeId, "ORDER_COLLECT", order.id, tx);
            return Boolean(result.count);
          });
          if (!changed) return NextResponse.json({ error: "El pedido ha cambiado" }, { status: 409 });
          after(() => issueInvoiceSafe(order.id));
          return NextResponse.json({ orderId: order.id, status: order.status, courier: null, refundError: null });
        }

        const allowed = VALID_TRANSITIONS[order.status] ?? [];
              const deliveringOnPickup = newStatus === "DELIVERING" && order.channel !== "DELIVERY";
              if (!allowed.includes(newStatus) || deliveringOnPickup) {
                        return NextResponse.json(
                            { error: `Transicion invalida: ${order.status} -> ${newStatus}` },
                            { status: 400 }
                                  );
              }

        // Cancelar: una sola función deshace stock, tarjeta regalo, repartidor,
        // devolución por la pasarela y rectificativa (la misma que usa el cliente).
        if (newStatus === "CANCELLED") {
          if (order.paymentStatus === "PAID" && !access.refunds) return NextResponse.json({ error: "Tu puesto no puede realizar devoluciones" }, { status: 403 });
          const r = await cancelOrder(orderId, "RESTAURANT", null, {
            requireUnpaid: !access.refunds,
            settleInPerson: async (tx, cancelled) => {
              if (cancelled.paymentStatus !== "PAID" || cancelled.paymentProvider || !cancelled.storeId ||
                  !["CASH", "CARD_TERMINAL", "BIZUM"].includes(cancelled.paymentMethod)) return false;
              const original = cancelled.cashSessionId
                ? await tx.cashSession.findFirst({ where: { id: cancelled.cashSessionId, tenantId: cancelled.tenantId, storeId: cancelled.storeId } })
                : null;
              const till = await cashSessionForPayment(tx, cancelled.tenantId, cancelled.storeId, original?.registerId);
              if (!till) throw new CashClosedError();
              const previous = await tx.cashRefund.aggregate({ where: { orderId: cancelled.id }, _sum: { cashCents: true, otherCents: true } });
              const originalCash = cancelled.paymentMethod === "CASH" ? cancelled.totalCents : cancelled.cashPartCents;
              const cashCents = originalCash - (previous._sum.cashCents ?? 0);
              const otherCents = cancelled.totalCents - originalCash - (previous._sum.otherCents ?? 0);
              if (cashCents + otherCents > 0) {
                const refund = await tx.cashRefund.create({ data: {
                  tenantId: cancelled.tenantId, storeId: cancelled.storeId, sessionId: till.id, orderId: cancelled.id,
                  userId: session.userId, requestId: `cancel:${cancelled.id}`, cashCents, otherCents,
                  method: cancelled.paymentMethod, reason: "Anulación de pedido", createdAt: new Date(),
                } });
                const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: cancelled.tenantId }, select: { settings: true } });
                await rectifyCashRefund(tx, { ...cancelled, storeId: cancelled.storeId, tenant }, refund.id, cashCents + otherCents - cancelled.tipCents + cancelled.giftCardCents);
              }
              if (cashCents + otherCents === 0) return false;
              const paidAt = cancelled.paidAt ?? cancelled.createdAt;
              const legacy = original ? null : await tx.cashSession.findFirst({
                where: { tenantId: cancelled.tenantId, storeId: cancelled.storeId, registerId: null, openedAt: { lte: paidAt }, OR: [{ closedAt: null }, { closedAt: { gt: paidAt } }] },
                orderBy: { openedAt: "desc" }, select: { id: true },
              });
              await tx.order.update({ where: { id: cancelled.id }, data: { paymentStatus: "REFUNDED", cashSessionId: original?.id ?? legacy?.id } });
              return true;
            },
            onCancel: async (tx, cancelled) => {
              await employeeOperation(session, order.tenantId, order.storeId, "ORDER_CANCEL", order.id, tx);
              if (cancelled.paymentStatus === "PAID") await employeeOperation(session, order.tenantId, order.storeId, "ORDER_REFUND_REQUEST", order.id, tx);
            },
          });
          if (r.order.paymentStatus === "PAID") {
            after(async () => {
              const invoice = await prisma.invoice.findFirst({ where: { orderId: order.id, cashRefund: { requestId: `cancel:${order.id}` } } });
              if (invoice) await queueInvoiceSubmission(invoice);
            });
            const payment = await prisma.order.findUnique({ where: { id: order.id }, select: { paymentStatus: true } });
            if (payment?.paymentStatus === "REFUNDED") await employeeOperation(session, order.tenantId, order.storeId, "ORDER_REFUND", order.id);
          }
          return NextResponse.json({ orderId: r.order.id, status: r.order.status, courier: toPublicCourier(r.courier), refundError: r.refundError });
        }

        // Al entregar un pedido pendiente de cobro se apunta cómo ha pagado.
        const collect = newStatus === "DELIVERED" && paidWith && order.paymentStatus !== "PAID" && order.paymentStatus !== "REFUNDED";
        const changed = await prisma.$transaction(async (tx) => {
          const cash = collect && order.storeId ? await cashSessionForPayment(tx, order.tenantId, order.storeId) : null;
          if (collect && !cash) throw new CashClosedError();
          const result = await tx.order.updateMany({
            where: { id: orderId, status: order.status, paymentStatus: order.paymentStatus },
            data: { status: newStatus as OrderStatus, ...(collect && { cashSessionId: cash?.id, paymentStatus: "PAID", paymentMethod: paidWith as PaymentMethod, paidAt: new Date() }) },
          });
          if (!result.count) return false;
          await employeeOperation(session, order.tenantId, order.storeId, `ORDER_${newStatus}`, order.id, tx);
          if (collect) await employeeOperation(session, order.tenantId, order.storeId, "ORDER_COLLECT", order.id, tx);
          return true;
        });
        if (!changed) return NextResponse.json({ error: "El pedido ha cambiado" }, { status: 409 });

        // Repartidor externo: se pide al aceptar un pedido a domicilio (si está activado).
        let courier = null;
        if (!order.marketplaceOrderId && order.channel === "DELIVERY" && (newStatus === "PREPARING" || newStatus === "ACCEPTED")) {
          const account = await courierAccount(order.tenantId);
          if (account?.impl && account.row.autoRequest) courier = await requestCourier(order.id);
        }

        // VeriFactu: cobrado al entregar → factura.
        if (newStatus === "DELIVERED" && paidWith) after(() => issueInvoiceSafe(order.id));
        const refundError = null;

        return NextResponse.json({ orderId: order.id, status: newStatus, courier: toPublicCourier(courier), refundError });
      } catch (err) {
              if (err instanceof VerifactuError) return NextResponse.json({ error: err.message }, { status: 409 });
              if (err instanceof CashClosedError) return NextResponse.json({ error: err.message }, { status: 409 });
              if (err instanceof RefundPermissionError) return NextResponse.json({ error: "Tu puesto no puede realizar devoluciones" }, { status: 403 });
              console.error("[PATCH /api/orders/status]", err);
              return NextResponse.json({ error: "Error interno" }, { status: 500 });
      }
}
