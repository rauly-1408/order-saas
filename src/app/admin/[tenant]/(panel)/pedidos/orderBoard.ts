import { MARKETPLACE_SOURCES, type MarketplaceSource } from "@/app/lib/marketplaceSources";
// Configuración del tablero de pedidos: tipos, columnas, siguiente acción y
// semáforo del temporizador. Sin React — solo datos y funciones puras.
import type { CourierView } from "@/app/lib/couriers/labels";

export type OrderItem = {
  id: string;
  productName: string;
  quantity: number;
  totalCents: number;
  modifiers: unknown; // JSON snapshot: OrderLineModifier[] (ver lib/menuOptions)
  note?: string | null; // nota de la línea (Caja)
  discountCents?: number; // descuento manual de la línea (Caja)
};

export type Order = {
  id: string;
  orderNumber: number | null;
  status: string;
  channel: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  notes: string | null;
  totalCents: number;
  discountCents?: number;
  coupon?: { code: string } | null;
  promotion?: { name: string } | null;
  scheduledFor?: string | null; // pedido programado por el cliente
  promotionDiscountCents?: number;
  loyaltyDiscountCents?: number;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  courier?: CourierView | null; // repartidor externo (Glovo, modo prueba…)
  deliveryRider?: { id: string; name: string; active: boolean } | null; // repartidor propio asignado
  paymentMethod?: "IN_STORE" | "CARD" | "BIZUM" | "CASH" | "CARD_TERMINAL";
  source?: "ONLINE" | "COUNTER" | "PHONE" | "TABLE" | MarketplaceSource;
  marketplaceOrderId?: string | null;
  cancelledBy?: "RESTAURANT" | "CUSTOMER" | "SYSTEM" | null;
  cancelReason?: "MISTAKE" | "ADDRESS_TIME" | "CHANGED_MIND" | null;
  dineIn?: boolean;
  paymentStatus?: "UNPAID" | "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  tipCents?: number;
  giftCardCents?: number;
  storeId?: string;
};

export type Estimates = { deliveryMinutes: number; pickupMinutes: number };

export type ColumnKey = "NEW" | "PREPARING" | "READY" | "DELIVERING";

export type Column = {
  key: ColumnKey;
  label: string;
  emoji: string;
  statuses: string[];
  accent: string; // clases Tailwind del acento de la columna
};

// ACCEPTED se agrupa con los nuevos: el panel ya no lo usa, pero puede haber
// pedidos antiguos en ese estado.
export const COLUMNS: Column[] = [
  { key: "NEW", label: "Nuevos", emoji: "🔔", statuses: ["CREATED", "ACCEPTED"], accent: "text-[var(--p-accent)]" },
  { key: "PREPARING", label: "Preparando", emoji: "🔥", statuses: ["PREPARING"], accent: "text-amber-600" },
  { key: "READY", label: "Listos", emoji: "✅", statuses: ["READY"], accent: "text-emerald-600" },
  { key: "DELIVERING", label: "En reparto", emoji: "🛵", statuses: ["DELIVERING"], accent: "text-sky-600" },
];

export type NextAction = { status: string; label: string };

// Una sola acción principal por tarjeta.
export function nextAction(order: Order): NextAction | null {
  switch (order.status) {
    case "CREATED":
    case "ACCEPTED":
      return { status: "PREPARING", label: "Aceptar" };
    case "PREPARING":
      return { status: "READY", label: "Marcar listo" };
    case "READY":
      return order.channel === "DELIVERY"
        ? { status: "DELIVERING", label: "Enviar a reparto" }
        : { status: "DELIVERED", label: "Entregado" };
    case "DELIVERING":
      return { status: "DELIVERED", label: "Entregado" };
    default:
      return null;
  }
}

// Arrastrar: a qué columna se puede soltar la tarjeta (solo hacia delante, la
// misma transición que el botón). "DONE" es la zona «Entregado» que aparece al
// arrastrar un pedido listo o en reparto.
export type DropKey = ColumnKey | "DONE";

export function dropTarget(order: Order): DropKey | null {
  const next = nextAction(order);
  if (!next) return null;
  if (next.status === "DELIVERED") return "DONE";
  return COLUMNS.find((c) => c.statuses.includes(next.status))?.key ?? null;
}

// También en «Listos»: cliente que no viene a recoger (sin devolver el stock).
export function canCancel(order: Order): boolean {
  return ["CREATED", "ACCEPTED", "PREPARING", "READY"].includes(order.status);
}

export type TimerTone = "ok" | "warn" | "late";

// Semáforo: verde < 70% del tiempo estimado, naranja hasta el 100%, rojo pasado.
export function timerTone(order: Order, estimates: Estimates, now: number): TimerTone {
  const limitMin = order.channel === "DELIVERY" ? estimates.deliveryMinutes : estimates.pickupMinutes;
  const elapsedMin = (now - new Date(order.createdAt).getTime()) / 60_000;
  const ratio = elapsedMin / limitMin;
  if (ratio >= 1) return "late";
  if (ratio >= 0.7) return "warn";
  return "ok";
}

export function elapsedLabel(fromIso: string, now: number): string {
  const secs = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000));
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)} min`;
  return `${Math.floor(secs / 3600)} h ${Math.floor((secs % 3600) / 60)} min`;
}

export { modifierLabels } from "@/app/lib/menuOptions";

// "612345678" -> "612 34 56 78"; "+34612345678" -> "+34 612 34 56 78".
// Si no es un número español de 9 dígitos, se devuelve tal cual.
export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("34") ? digits.slice(2) : digits.length === 13 && digits.startsWith("0034") ? digits.slice(4) : digits;
  if (local.length !== 9) return raw;
  const pretty = `${local.slice(0, 3)} ${local.slice(3, 5)} ${local.slice(5, 7)} ${local.slice(7)}`;
  return local === digits ? pretty : `+34 ${pretty}`;
}

export function orderLabel(order: Order): string {
  return order.orderNumber != null ? `#${order.orderNumber}` : order.id.slice(0, 6).toUpperCase();
}

export const toEuros = (cents: number) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(cents / 100);

// Etiquetas de la Caja para la tarjeta del pedido.
export const SOURCE_LABEL: Record<string, string> = { COUNTER: "Mostrador", PHONE: "Teléfono", ...MARKETPLACE_SOURCES };

// Mismas palabras en todo el panel (Inicio, Pedidos, Caja, avisos):
// de dónde viene y cómo es el pedido. Los de mesa no son «para recoger».
export const fromLabel = (source?: string | null) => (source === "TABLE" ? "Sala" : SOURCE_LABEL[source ?? ""] ?? "Online");
export function howLabel(o: { channel: string; source?: string | null; dineIn?: boolean | null }): string {
  if (o.source === "TABLE") return "En sala";
  if (o.channel === "DELIVERY") return "A domicilio";
  if (o.dineIn) return "Comer aquí";
  return o.source === "ONLINE" || !o.source || (o.source in MARKETPLACE_SOURCES) ? "Para recoger" : "Para llevar";
}
export const CANCEL_REASON_LABEL: Record<string, string> = { MISTAKE: "se equivocó", ADDRESS_TIME: "dirección u hora incorrecta", CHANGED_MIND: "ya no lo quería" };
// «Cancelado», «Cancelado por el cliente · se equivocó» o «Pago no completado».
export function cancelLabel(order: Order): string {
  if (order.cancelledBy === "CUSTOMER") return `Cancelado por el cliente${order.cancelReason ? ` · ${CANCEL_REASON_LABEL[order.cancelReason] ?? ""}` : ""}`;
  if (order.cancelledBy === "SYSTEM") return "Pago no completado";
  return "Cancelado";
}
export const PAYMENT_LABEL: Record<string, string> = { CASH: "efectivo", CARD_TERMINAL: "datáfono", BIZUM: "Bizum", CARD: "tarjeta online", IN_STORE: "al recoger" };
