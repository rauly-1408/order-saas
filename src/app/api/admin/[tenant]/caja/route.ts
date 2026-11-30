import { NextRequest, NextResponse, after } from "next/server";
import { Prisma } from "@prisma/client";
import { CashClosedError } from "@/app/lib/cashRegister";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessArea, getSessionFromRequest } from "@/app/lib/auth";
import { storeForSession } from "@/app/lib/stores";
import { accessOf } from "@/app/lib/roles";
import { getStoreOps, leadMinutes } from "@/app/lib/storeOps";
import { normalizePostalCode, zoneForPostalCode } from "@/app/lib/storeStatus";
import { customerPerkState, loadPerks } from "@/app/lib/perks";
import { bestPromotion, rewardDiscount } from "@/app/lib/promotions";
import { couponDiscount, couponProblem, normalizeCode } from "@/app/lib/retention";
import { invalidLine, priceOrderItems, type OrderLineInput } from "@/app/lib/orderPricing";
import { CouponError, createOrderWithNumber } from "@/app/lib/createOrder";
import { notifyNewOrder } from "@/app/lib/notifyOrder";
import { cleanText } from "@/app/lib/text";
import { printOnNewOrder, readPrinting } from "@/app/lib/printing";
import { issueInvoiceSafe } from "@/app/lib/verifactu";
import { bestDiscount, collaboratorByCode, collaboratorDiscountCents, commissionCents } from "@/app/lib/collaborators";
import { once, requestIdOf } from "@/app/lib/idempotency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/[tenant]/caja → pedido tomado en el mostrador o por teléfono.
// Lo puede usar cualquier usuario del restaurante (también el rol «Pedidos»).
// A diferencia de la tienda: no exige teléfono, no comprueba el horario y el
// cobro en efectivo/datáfono/Bizum queda pagado al crearse. Ver docs/CAJA.md

type Body = {
  items?: OrderLineInput[];
  source?: "COUNTER" | "PHONE";
  dineIn?: boolean;
  channel?: "TAKEAWAY" | "DELIVERY";
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerPostalCode?: string;
  notes?: string;
  couponCode?: string;
  registerId?: string;
  paymentMethod?: "CASH" | "CARD_TERMINAL" | "BIZUM" | "IN_STORE";
  cashTenderedCents?: number;
  cashPartCents?: number; // pago mixto: lo que paga en efectivo (el resto, datáfono o Bizum)
  storeId?: string;
  collaboratorCode?: string; // pedido de un colaborador (la RRPP que llama): se lleva su %
  requestId?: string; // venta guardada sin conexión: no se duplica al reenviarla
};

const PHONE = /^(?:\+34|0034)?[6789]\d{8}$/;
const RETRIES = 5;

export async function POST(req: NextRequest) {
  try {
    const slug = new URL(req.url).pathname.split("/").at(-2) ?? "";
    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    if (!tenant) return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    const session = await getSessionFromRequest(req);
    if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    if (session.role !== "SUPERADMIN" && session.tenantId !== tenant.id) return NextResponse.json({ error: "Prohibido" }, { status: 403 });
    const b = ((await req.json().catch(() => null)) ?? {}) as Body;
    // Caja: quien tenga Caja. Pedido por teléfono (desde Pedidos): también quien tenga Pedidos.
    const noCaja = denyUnlessArea(session, "caja");
    const phoneFromPedidos = b.source === "PHONE" && !denyUnlessArea(session, "pedidos");
    if (noCaja && !phoneFromPedidos) return noCaja;
    const access = accessOf(session);
    const requestId = requestIdOf(b.requestId);
    const paid = b.paymentMethod !== "IN_STORE";
    if (paid && !requestId) return NextResponse.json({ error: "Falta el identificador del cobro." }, { status: 400 });
    if (paid && !access.cobrar) return NextResponse.json({ error: "No tienes permiso para cobrar" }, { status: 403 });
    const cashRequestId = requestId ? `counter:${session.userId}:${requestId}` : null;
    if (cashRequestId) {
      const previous = await prisma.order.findUnique({ where: { tenantId_cashRequestId: { tenantId: tenant.id, cashRequestId } } });
      if (previous) {
        if ((session.storeId && session.storeId !== previous.storeId) || (b.storeId && b.storeId !== previous.storeId)) {
          return NextResponse.json({ error: "Local no autorizado" }, { status: 403 });
        }
        const invoice = await prisma.invoice.findFirst({ where: { orderId: previous.id, invoiceType: "F2" }, select: { numSerie: true } });
        const cashDue = previous.paymentMethod === "CASH" ? previous.totalCents : previous.cashPartCents;
        return NextResponse.json({
          askReceipt: previous.paymentStatus === "PAID" && !readPrinting(tenant.settings).autoReceipt,
          orderId: previous.id, orderNumber: previous.orderNumber, totalCents: previous.totalCents, discountCents: previous.discountCents,
          invoiceNumber: invoice?.numSerie ?? null,
          changeCents: previous.cashTenderedCents == null ? null : previous.cashTenderedCents - cashDue,
        });
      }
    }
    return await once(tenant.id, cashRequestId, async () => {
      const items = Array.isArray(b.items) ? b.items : [];
      if (!items.length || items.some(invalidLine)) return NextResponse.json({ error: "Añade algo al pedido" }, { status: 400 });
      const source = b.source === "PHONE" ? "PHONE" : "COUNTER";
      const channel = b.channel === "DELIVERY" ? "DELIVERY" : "TAKEAWAY";
      const dineIn = channel === "TAKEAWAY" && b.dineIn === true;
      const paymentMethod = (["CASH", "CARD_TERMINAL", "BIZUM", "IN_STORE"] as const).find((m) => m === b.paymentMethod) ?? "CASH";
      const customerPhone = typeof b.customerPhone === "string" ? b.customerPhone.replace(/[\s-]/g, "") : "";
      if (customerPhone && !PHONE.test(customerPhone)) return NextResponse.json({ error: "Teléfono no válido" }, { status: 400 });
      const customerName = cleanText(b.customerName, 80) || (source === "PHONE" ? "Teléfono" : "Mostrador");
      const customerAddress = cleanText(b.customerAddress, 200);
      if (channel === "DELIVERY" && !customerAddress) return NextResponse.json({ error: "Escribe la dirección de entrega" }, { status: 400 });
      if (paymentMethod !== "IN_STORE" && !access.cobrar) return NextResponse.json({ error: "No tienes permiso para cobrar" }, { status: 403 });
      const cashPart = (paymentMethod === "CARD_TERMINAL" || paymentMethod === "BIZUM") && Number.isInteger(b.cashPartCents) && (b.cashPartCents as number) > 0 ? (b.cashPartCents as number) : 0;
      const cashTendered = (paymentMethod === "CASH" || cashPart > 0) && Number.isInteger(b.cashTenderedCents) && (b.cashTenderedCents as number) >= 0 ? (b.cashTenderedCents as number) : null;

      // Local: el de la sesión (rol «Pedidos» limitado) o el elegido / el primero.
      const storeId = await storeForSession(tenant.id, session.storeId, b.storeId);
      if (!storeId) return NextResponse.json({ error: session.storeId ? "Tu local no está activo. Habla con el gerente." : "No hay ningún local activo" }, { status: 400 });
      if (typeof b.storeId === "string" && b.storeId !== storeId) return NextResponse.json({ error: "Local no autorizado" }, { status: 403 });
      const registerId = typeof b.registerId === "string" && b.registerId ? b.registerId : null;
      if (registerId && !await prisma.cashRegister.findFirst({ where: { id: registerId, tenantId: tenant.id, storeId } })) return NextResponse.json({ error: "Caja no autorizada" }, { status: 403 });
      const ops = await getStoreOps(tenant.id, tenant.settings, new Date(), storeId);
      if (!ops) return NextResponse.json({ error: "Local no encontrado" }, { status: 404 });

      if (!access.discounts && ((typeof b.couponCode === "string" && b.couponCode.trim()) || b.collaboratorCode || items.some((line) => Number(line.discountCents) > 0))) return NextResponse.json({ error: "No tienes permiso para aplicar descuentos" }, { status: 403 });
      const priced = await priceOrderItems(tenant.id, items, { allowDiscount: access.discounts });
      if ("error" in priced) return NextResponse.json({ error: priced.error }, { status: 400 });
      const { linesCreate, cartLines, consumption, subtotalCents } = priced;

      // Envío a domicilio: tarifa del local o de la zona si hay código postal.
      const postalCode = b.customerPostalCode ? normalizePostalCode(b.customerPostalCode) : "";
      let feesCents = 0;
      if (channel === "DELIVERY") {
        feesCents = ops.deliveryFeeCents;
        const zone = postalCode.length === 5 ? zoneForPostalCode(ops.zones.filter((z) => z.active), postalCode) : null;
        if (zone) feesCents = zone.feeCents;
      }

      // Descuentos como en la tienda: premio de sellos (si hay teléfono: el
      // personal lo ha comprobado en persona), promoción automática o cupón.
      const perks = await loadPerks(tenant.id, tenant.settings, tenant.addons);
      const state = customerPhone ? await customerPerkState(prisma, tenant.id, customerPhone, perks.loyalty) : { firstOrder: null, loyalty: null };
      let loyaltyDiscountCents = 0;
      if (perks.loyalty && state.loyalty?.rewardAvailable) loyaltyDiscountCents = rewardDiscount(perks.loyalty, cartLines).discountCents;
      const afterLoyalty = subtotalCents - loyaltyDiscountCents;
      const promo = bestPromotion(perks.promotions, { subtotalCents: afterLoyalty, feesCents, channel, salesChannel: "POS", firstOrder: state.firstOrder, lines: cartLines });
      const code = typeof b.couponCode === "string" && b.couponCode.trim() ? normalizeCode(b.couponCode) : "";
      let coupon: { id: string; oncePerCustomer: boolean; maxRedemptions: number | null } | null = null;
      let couponDiscountCents = 0;
      if (code) {
        const found = tenant.addons.includes("RETENTION") ? await prisma.coupon.findUnique({ where: { tenantId_code: { tenantId: tenant.id, code } } }) : null;
        if (!found) return NextResponse.json({ error: "Ese cupón no existe" }, { status: 400 });
        const problem = couponProblem(found, subtotalCents);
        if (problem) return NextResponse.json({ error: problem }, { status: 400 });
        coupon = { id: found.id, oncePerCustomer: found.oncePerCustomer, maxRedemptions: found.maxRedemptions };
        couponDiscountCents = couponDiscount(found, afterLoyalty);
      }
      const collab = b.collaboratorCode ? await collaboratorByCode(tenant.id, b.collaboratorCode) : null;
      // Promoción, cupón y descuento del colaborador no se acumulan: gana el que más ahorra.
      const collabOffer = collab ? collaboratorDiscountCents(afterLoyalty, collab.discountPct) : 0;
      const winner = bestDiscount(promo?.discountCents ?? 0, couponDiscountCents, collabOffer);
      const usePromo = winner === "promo" && !!promo;
      if (winner !== "coupon") {
        coupon = null;
        couponDiscountCents = 0;
      }
      const promotionDiscountCents = usePromo ? promo.discountCents : 0;
      const collabDiscountCents = winner === "collab" ? collabOffer : 0;
      const discountCents = Math.min(loyaltyDiscountCents + promotionDiscountCents + couponDiscountCents + collabDiscountCents, subtotalCents + feesCents);
      const totalCents = subtotalCents + feesCents - discountCents;
      if (cashPart && cashPart >= totalCents) return NextResponse.json({ error: "La parte en efectivo tiene que ser menor que el total" }, { status: 400 });
      if (cashTendered != null && cashTendered < (cashPart || totalCents)) return NextResponse.json({ error: "El efectivo entregado no llega" }, { status: 400 });

      let order: Awaited<ReturnType<typeof createOrderWithNumber>> | null = null;
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        try {
          order = await createOrderWithNumber({
            tenantId: tenant.id,
            storeId,
            channel,
            customerName,
            customerPhone,
            customerAddress: customerAddress || null,
            customerPostalCode: postalCode || null,
            notes: cleanText(b.notes, 300) || null,
            marketingConsent: false,
            currency: ((tenant.settings as Record<string, unknown>)?.currency as string) ?? "EUR",
            subtotalCents,
            feesCents,
            discountCents,
            totalCents,
            coupon,
            promotionId: usePromo ? promo.promotion.id : null,
            promotionDiscountCents,
            collaboratorDiscountCents: collabDiscountCents,
            loyaltyDiscountCents,
            estimatedReadyAt: new Date(Date.now() + 60_000 * leadMinutes(ops, channel)),
            scheduledFor: null,
            payment: { method: paymentMethod, provider: null, paid: paymentMethod !== "IN_STORE" },
            tipCents: 0,
            giftCard: null,
            retention: tenant.addons.includes("RETENTION"),
            lines: linesCreate,
            consumption: tenant.addons.includes("COSTS") ? consumption : [],
            costs: tenant.addons.includes("COSTS"),
            source,
            dineIn,
            registerId, cashRequestId,
            createdByUserId: session.userId,
            auditActions: ["ORDER_CREATE", ...(paymentMethod !== "IN_STORE" ? ["ORDER_COLLECT"] : []),
              ...(discountCents || linesCreate.some((line) => Number(line.discountCents) > 0) ? ["ORDER_DISCOUNT"] : [])],
            cashTenderedCents: cashTendered,
            cashPartCents: cashPart,
            collaborator: collab && { id: collab.id, commissionCents: commissionCents(subtotalCents - discountCents, collab.commissionPct) },
          });
          break;
        } catch (err) {
          if (err instanceof CashClosedError) return NextResponse.json({ error: err.message }, { status: 409 });
          if (err instanceof CouponError) return NextResponse.json({ error: err.message }, { status: 400 });
          const collision = err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2002" || err.code === "P2034");
          if (!collision || attempt === RETRIES - 1) throw err;
          await new Promise((r) => setTimeout(r, 10 + Math.random() * 30));
        }
      }
      if (!order) throw new Error("No se pudo crear el pedido");
      // VeriFactu: la factura simplificada se emite al cobrar (si está activo).
      const invoice = await issueInvoiceSafe(order.id);
      after(() => Promise.all([notifyNewOrder(order!.id), printOnNewOrder(order!.id, access.drawer && !registerId)]));
      return NextResponse.json({
        invoiceNumber: invoice?.numSerie ?? null,
        askReceipt: order.paymentStatus === "PAID" && !readPrinting(tenant.settings).autoReceipt,
        orderId: order.id,
        orderNumber: order.orderNumber,
        totalCents: order.totalCents,
        discountCents,
        changeCents: cashTendered != null ? cashTendered - (cashPart || totalCents) : null,
      });
    });
  } catch (err) {
    console.error("[POST /api/admin/caja]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
