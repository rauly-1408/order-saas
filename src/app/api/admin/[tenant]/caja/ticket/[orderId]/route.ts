import { NextRequest, NextResponse } from "next/server";
import type { PaymentMethod } from "@prisma/client";
import { lockCashStore } from "@/app/lib/cashRegister";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessArea, getSessionFromRequest } from "@/app/lib/auth";
import { accessOf } from "@/app/lib/roles";
import { readVerifactu } from "@/app/lib/verifactu";
import { canVoidTerminalPayment, isUnsplitTerminalTablePayment, voidTerminalPaymentInTransaction, voidTerminalPaymentEnabled, VOID_TERMINAL_PAYMENT } from "@/app/lib/voidTerminalPayment";
import { modifierLabels } from "@/app/lib/menuOptions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Un ticket de «Hoy en caja»: GET → qué se cobró; PATCH { method } → cambiar la
// forma de pago (dijo tarjeta y pagó en efectivo o Bizum). El importe y la
// factura no cambian: la forma de pago no va en la factura simplificada, solo en
// el cuadre de la caja. Quien puede cobrar. Ver docs/CAJA.md
const METHODS: PaymentMethod[] = ["CASH", "CARD_TERMINAL", "BIZUM"];

async function load(req: NextRequest, params: Promise<{ tenant: string; orderId: string }>) {
  const { tenant: slug, orderId } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, settings: true } });
  if (!tenant) return { error: NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 }) };
  const session = await getSessionFromRequest(req);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  if (session.role !== "SUPERADMIN" && session.tenantId !== tenant.id) return { error: NextResponse.json({ error: "Prohibido" }, { status: 403 }) };
  const noArea = denyUnlessArea(session, "caja");
  if (noArea) return { error: noArea };
  if (!session.seesTakings) return { error: NextResponse.json({ error: "No tienes permiso para ver lo recaudado" }, { status: 403 }) };
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId: tenant.id } });
  if (!order) return { error: NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 }) };
  if (session.storeId && session.storeId !== order.storeId) return { error: NextResponse.json({ error: "Este pedido es de otro local" }, { status: 403 }) };
  return { session, order, fiscalEnabled: readVerifactu(tenant.settings).enabled };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string; orderId: string }> }) {
  const a = await load(req, params);
  if ("error" in a) return a.error;
  const { tenant: slug } = await params;
  const lines = await prisma.orderLine.findMany({ where: { orderId: a.order.id }, orderBy: { createdAt: "asc" }, select: { id: true, productName: true, quantity: true, totalCents: true, modifiers: true, note: true } });
  const invoice = await prisma.invoice.findFirst({ where: { orderId: a.order.id, invoiceType: "F2" }, select: { numSerie: true } });
  const voidEntry = a.order.status === "CANCELLED" ? await prisma.employeeOperation.findFirst({
    where: { tenantId: a.order.tenantId, storeId: a.order.storeId, targetId: a.order.id, action: VOID_TERMINAL_PAYMENT },
    select: { details: true },
  }) : null;
  const details = voidEntry?.details;
  const voidReason = details && typeof details === "object" && !Array.isArray(details) && typeof details.reason === "string" ? details.reason : null;
  return NextResponse.json({
    voidReason,
    voidCashSessionId: voidTerminalPaymentEnabled(slug) && canVoidTerminalPayment(a.session) && !a.fiscalEnabled && !invoice && isUnsplitTerminalTablePayment(a.order)
      ? a.order.cashSessionId : null,
    lines: lines.map((l) => ({ id: l.id, name: l.productName, quantity: l.quantity, totalCents: l.totalCents, modifiers: modifierLabels(l.modifiers), note: l.note })),
    invoiceNumber: invoice?.numSerie ?? null,
    paidAt: a.order.paidAt,
    notes: a.order.notes,
    customer: {
      name: a.order.customerName,
      phone: a.order.customerPhone,
      address: [a.order.customerAddress, a.order.customerPostalCode].filter(Boolean).join(", ") || null,
      email: a.order.customerId ? ((await prisma.customer.findUnique({ where: { id: a.order.customerId }, select: { email: true } }))?.email ?? null) : null,
    },
    channel: a.order.channel,
    dineIn: a.order.dineIn,
    source: a.order.source,
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string; orderId: string }> }) {
  try {
    const a = await load(req, params);
    if ("error" in a) return a.error;
    if (!accessOf(a.session).cobrar) return NextResponse.json({ error: "Tu puesto no puede cambiar cobros: avisa al encargado" }, { status: 403 });
    const b = ((await req.json().catch(() => null)) ?? {}) as { method?: unknown };
    const method = b.method as PaymentMethod;
    if (!METHODS.includes(method)) return NextResponse.json({ error: "Elige efectivo, datáfono o Bizum" }, { status: 400 });
    const o = a.order;
    if (o.status === "CANCELLED" || o.paymentStatus !== "PAID") return NextResponse.json({ error: "Este pedido no está cobrado" }, { status: 409 });
    if (o.paymentProvider) return NextResponse.json({ error: "Se pagó online: la forma de pago no se puede cambiar" }, { status: 409 });
    if (!METHODS.includes(o.paymentMethod)) return NextResponse.json({ error: "Esta forma de pago no se puede cambiar" }, { status: 409 });
    // Pasa a ser un pago de una sola forma (si era mixto, deja de serlo).
    const changed = await prisma.$transaction(async (tx) => {
      if (o.storeId) await lockCashStore(tx, o.storeId);
      if (await tx.cashRefund.count({ where: { orderId: o.id } })) return false;
      if (o.cashSessionId) {
        const cash = await tx.cashSession.findFirst({ where: { id: o.cashSessionId, tenantId: o.tenantId, closedAt: null }, include: { shifts: { orderBy: { number: "desc" }, take: 1 } } });
        if (!cash || (cash.shifts[0] && (o.paidAt ?? o.createdAt) < cash.shifts[0].endedAt)) return false;
      }
      const result = await tx.order.updateMany({ where: { id: o.id, status: { not: "CANCELLED" }, paymentStatus: "PAID", paymentMethod: o.paymentMethod }, data: { paymentMethod: method, cashPartCents: 0, cashTenderedCents: null } });
      if (result.count) await employeeOperation(a.session, o.tenantId, o.storeId, "ORDER_PAYMENT_METHOD", o.id, tx);
      return Boolean(result.count);
    });
    if (!changed) return NextResponse.json({ error: "El cobro ha cambiado o su turno ya está cerrado" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[PATCH /api/admin/caja/ticket]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

// Anulación contable de un datáfono que no se llegó a cobrar, no devolución.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string; orderId: string }> }) {
  const { tenant: slug } = await params;
  if (!voidTerminalPaymentEnabled(slug)) return NextResponse.json({ error: "Anulación no disponible" }, { status: 404 });
  try {
    const a = await load(req, params);
    if ("error" in a) return a.error;
    if (!canVoidTerminalPayment(a.session)) return NextResponse.json({ error: "Avísale al encargado para corregir este ticket" }, { status: 403 });
    const body = await req.json().catch(() => null);
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (body?.confirmedNoCharge !== true || reason.length < 5 || reason.length > 160 || typeof body?.sessionId !== "string") {
      return NextResponse.json({ error: "Confirma que no hubo un cobro real e indica el motivo (de 5 a 160 caracteres)" }, { status: 400 });
    }
    const result = await prisma.$transaction((tx) => voidTerminalPaymentInTransaction(
      tx, { tenantId: a.order.tenantId, storeId: a.session.storeId, userId: a.session.userId },
      { orderId: a.order.id, storeId: a.order.storeId, sessionId: body.sessionId, reason },
      (settings) => readVerifactu(settings).enabled, lockCashStore,
    ));
    return "error" in result ? NextResponse.json({ error: result.error }, { status: result.status }) : NextResponse.json(result);
  } catch (error) {
    console.error("[POST /api/admin/caja/ticket]", error);
    return NextResponse.json({ error: "No se pudo anular el cobro registrado" }, { status: 500 });
  }
}
