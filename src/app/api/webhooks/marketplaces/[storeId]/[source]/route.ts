import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { createOrderWithNumber } from "@/app/lib/createOrder";
import { isMarketplaceSource, MARKETPLACE_SOURCES } from "@/app/lib/marketplaceSources";
import { prisma } from "@/app/lib/prisma";

const MAX_BODY_BYTES = 64 * 1024;
const orderSelect = { id: true, orderNumber: true } as const;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Se esperaba un objeto");
  return value as Record<string, unknown>;
}

function text(value: unknown, maxLength: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) throw new Error("Texto no válido");
  return value.trim();
}

function integer(value: unknown, max: number, min = 0): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new Error("Importe o cantidad no válidos");
  return value;
}

function list(value: unknown, max: number, min = 0): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new Error("Lista no válida");
  return value;
}

function parseOrder(value: unknown) {
  const order = object(value);
  if (order.channel !== "DELIVERY" && order.channel !== "TAKEAWAY") throw new Error("Canal no válido");
  if (typeof order.paid !== "boolean") throw new Error("Falta el estado del pago");
  const lines = list(order.items, 100, 1).map((value) => {
    const line = object(value);
    return {
      productId: "",
      productName: text(line.name, 160),
      quantity: integer(line.quantity, 100, 1),
      basePriceCents: integer(line.unitPriceCents, 1_000_000),
      totalCents: integer(line.totalCents, 1_000_000),
      note: line.note == null ? null : text(line.note, 500),
      modifiers: list(line.modifiers ?? [], 30).map(option => ({ groupCode: "EXTRA", option: text(option, 160) })),
    };
  });
  const subtotalCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
  const feesCents = integer(order.feesCents ?? 0, 1_000_000);
  const discountCents = integer(order.discountCents ?? 0, 1_000_000);
  const tipCents = integer(order.tipCents ?? 0, 1_000_000);
  const totalCents = integer(order.totalCents, 1_000_000);
  if (subtotalCents + feesCents + tipCents - discountCents !== totalCents) throw new Error("Los importes no cuadran");
  return {
    marketplaceOrderId: text(order.externalId, 160),
    channel: order.channel,
    paid: order.paid,
    customerName: order.customerName == null ? null : text(order.customerName, 160),
    notes: order.notes == null ? null : text(order.notes, 1000),
    lines,
    subtotalCents,
    feesCents,
    discountCents,
    tipCents,
    totalCents,
  } as const;
}

function credentials(storeId: string, source: string, authorization: string | null) {
  if (!authorization?.startsWith("Bearer ") || authorization.length > 300) return null;
  try {
    const stores = object(JSON.parse(process.env.MARKETPLACE_ORDER_CREDENTIALS ?? "{}"));
    if (!Object.hasOwn(stores, storeId)) return null;
    const store = object(stores[storeId]);
    if (!Object.hasOwn(store, source)) return null;
    const config = object(store[source]);
    if (typeof config.token !== "string" || config.token.length < 32 || config.token.length > 250) return null;
    const digest = (value: string) => createHash("sha256").update(value).digest();
    if (!timingSafeEqual(digest(config.token), digest(authorization.slice(7)))) return null;
    return { printKitchen: config.printKitchen === true };
  } catch {
    return null;
  }
}

async function readBody(request: Request) {
  if (!request.body) throw new Error("Falta el pedido");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("Pedido demasiado grande");
      }
      chunks.push(value);
    }
    return parseOrder(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request, context: { params: Promise<{ storeId: string; source: string }> }) {
  const { storeId, source } = await context.params;
  if (!isMarketplaceSource(source)) return NextResponse.json({ error: "Plataforma no válida" }, { status: 404 });
  const config = credentials(storeId, source, request.headers.get("authorization"));
  if (!config) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  let input;
  try {
    input = await readBody(request);
  } catch {
    return NextResponse.json({ error: "Pedido no válido" }, { status: 400 });
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { active: true, tenantId: true, estimatedDeliveryMinutes: true, estimatedPickupMinutes: true },
  });
  if (!store?.active) return NextResponse.json({ error: "Local no disponible" }, { status: 404 });

  const key = { storeId, source, marketplaceOrderId: input.marketplaceOrderId };
  const existingOrder = () => prisma.order.findUnique({
    where: { storeId_source_marketplaceOrderId: key },
    select: orderSelect,
  });
  const existing = await existingOrder();
  if (existing) return NextResponse.json({ ...existing, duplicate: true });

  const now = new Date();
  const minutes = input.channel === "DELIVERY" ? store.estimatedDeliveryMinutes : store.estimatedPickupMinutes;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const order = await createOrderWithNumber({
        ...input,
        ...key,
        tenantId: store.tenantId,
        customerName: input.customerName ?? MARKETPLACE_SOURCES[source],
        customerPhone: "",
        customerAddress: null,
        customerPostalCode: null,
        marketingConsent: false,
        currency: "EUR",
        payment: { method: input.paid ? "CARD" : "IN_STORE", provider: input.paid ? "MARKETPLACE" : null, paid: input.paid },
        estimatedReadyAt: new Date(now.getTime() + minutes * 60_000),
        scheduledFor: null,
        kitchenAt: config.printKitchen ? now : null,
        coupon: null,
        promotionId: null,
        promotionDiscountCents: 0,
        loyaltyDiscountCents: 0,
        giftCard: null,
        retention: false,
        consumption: [],
      });
      return NextResponse.json({ id: order.id, orderNumber: order.orderNumber, duplicate: false }, { status: 201 });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      const duplicate = await existingOrder();
      if (duplicate) return NextResponse.json({ ...duplicate, duplicate: true });
    }
  }
  return NextResponse.json({ error: "No se pudo asignar un número de pedido. Reintenta el envío." }, { status: 503 });
}
