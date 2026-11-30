// Promociones automáticas (sin código) y tarjeta de fidelidad. Funciones puras:
// las usan el servidor al crear el pedido (que es quien manda), la carta y el
// checkout para enseñar el descuento. Ver docs/PROMOCIONES-Y-FIDELIZACION.md
import { toMinutes } from "@/app/lib/storeStatus";

export type PromotionKind = "ORDER_PERCENT" | "ORDER_FIXED" | "FREE_DELIVERY" | "SECOND_UNIT_PERCENT";
export type Channel = "DELIVERY" | "TAKEAWAY";
export const PROMOTION_CHANNELS = ["WEB_DELIVERY", "WEB_PICKUP", "WEB_DINE_IN", "POS", "TABLE"] as const;
export type PromotionChannel = typeof PROMOTION_CHANNELS[number];

export type PromotionRule = {
  id: string;
  name: string;
  kind: PromotionKind;
  value: number;
  productIds: string[];
  minOrderCents: number;
  weekdays: number[]; // ISO 1-7; vacío = todos los días
  startTime: string | null; // "HH:MM"
  endTime: string | null;
  channel: Channel | null;
  salesChannels?: PromotionChannel[];
  firstOrderOnly: boolean;
  startsAt: Date | string | null;
  endsAt: Date | string | null;
  active: boolean;
};

export const WEEKDAY_SHORT = ["L", "M", "X", "J", "V", "S", "D"];
const WEEKDAY_NAME = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"];

const eur = (cents: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(cents / 100);

// ¿La promoción está en vigor en este momento? (fechas, día y franja horaria, en
// la hora del restaurante). El canal, el mínimo y el primer pedido van aparte.
export function promotionLiveAt(p: PromotionRule, now: Date, clock: { isoWeekday: number; minutes: number }): boolean {
  if (!p.active) return false;
  if (p.startsAt && new Date(p.startsAt) > now) return false;
  if (p.endsAt && new Date(p.endsAt) <= now) return false;
  if (p.weekdays.length && !p.weekdays.includes(clock.isoWeekday)) return false;
  if (p.startTime && p.endTime) {
    const from = toMinutes(p.startTime);
    const to = toMinutes(p.endTime);
    const inRange = to > from ? clock.minutes >= from && clock.minutes < to : clock.minutes >= from || clock.minutes < to;
    if (!inRange) return false;
  }
  return true;
}

export type PromoContext = { subtotalCents: number; feesCents: number; channel: Channel; firstOrder: boolean | null; salesChannel?: PromotionChannel; lines?: CartLine[] };

// Descuento de una promoción ya en vigor (0 si no se cumplen sus condiciones).
// firstOrder = null cuando aún no sabemos quién pide (checkout sin teléfono).
export function promotionDiscount(p: PromotionRule, ctx: PromoContext): number {
  if (p.salesChannels?.length) {
    if (!ctx.salesChannel || !p.salesChannels.includes(ctx.salesChannel)) return 0;
  } else if (p.channel && p.channel !== ctx.channel) return 0;
  if (ctx.subtotalCents < p.minOrderCents) return 0;
  if (p.firstOrderOnly && ctx.firstOrder !== true) return 0;
  if (p.kind === "FREE_DELIVERY") return ctx.channel === "DELIVERY" ? ctx.feesCents : 0;
  if (p.kind === "SECOND_UNIT_PERCENT") {
    const eligible = new Set(p.productIds ?? []);
    const pct = Math.min(Math.max(p.value, 0), 100);
    // Agrupa todas las unidades elegibles, aunque sean productos distintos.
    // En cada pareja se descuenta la unidad de menor precio para no aplicar
    // un descuento mayor que el necesario cuando los precios son diferentes.
    const unitPrices = (ctx.lines ?? [])
      .filter((line) => !!line.productId && eligible.has(line.productId))
      .flatMap((line) => Array.from({ length: Math.max(0, line.quantity) }, () => line.unitBaseCents))
      .sort((a, b) => b - a);
    const discountedPrices = unitPrices.filter((_, index) => index % 2 === 1);
    const raw = discountedPrices.reduce(
      (sum, price) => sum + Math.round((price * pct) / 100),
      0,
    );
    return Math.min(raw, ctx.subtotalCents);
  }
  const raw = p.kind === "ORDER_PERCENT" ? Math.round((ctx.subtotalCents * Math.min(Math.max(p.value, 0), 100)) / 100) : Math.max(p.value, 0);
  return Math.min(raw, ctx.subtotalCents);
}

// Las promociones no se acumulan: se aplica la que más ahorra.
export function bestPromotion<P extends PromotionRule>(promos: P[], ctx: PromoContext): { promotion: P; discountCents: number } | null {
  let best: { promotion: P; discountCents: number } | null = null;
  for (const p of promos) {
    const d = promotionDiscount(p, ctx);
    if (d > 0 && (!best || d > best.discountCents)) best = { promotion: p, discountCents: d };
  }
  return best;
}

// Texto para la carta y el panel: "20 % los martes de 20:00 a 23:00 · desde 15 €".
export function promotionLabel(p: Pick<PromotionRule, "kind" | "value">, lang: "es" | "en" = "es"): string {
  if (p.kind === "FREE_DELIVERY") return lang === "en" ? "Free delivery" : "Envío gratis";
  if (p.kind === "SECOND_UNIT_PERCENT") return lang === "en" ? `${p.value}% off the second item` : `${p.value} % en la segunda unidad`;
  if (lang === "en") return p.kind === "ORDER_PERCENT" ? `${p.value}% off` : `${eur(p.value)} off`;
  return p.kind === "ORDER_PERCENT" ? `${p.value} % de descuento` : `${eur(p.value)} de descuento`;
}

const WEEKDAY_NAME_EN = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

export function promotionConditions(p: PromotionRule, lang: "es" | "en" = "es"): string {
  const en = lang === "en";
  const parts: string[] = [];
  if (p.weekdays.length && p.weekdays.length < 7) {
    const days = [...p.weekdays].sort().map((d) => (en ? WEEKDAY_NAME_EN : WEEKDAY_NAME)[d - 1]);
    const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} ${en ? "and" : "y"} ${days[days.length - 1]}` : days[0];
    parts.push(en ? `on ${list}` : `los ${list}`);
  }
  if (p.startTime && p.endTime) parts.push(en ? `from ${p.startTime} to ${p.endTime}` : `de ${p.startTime} a ${p.endTime}`);
  if (p.salesChannels?.length && p.salesChannels.length < PROMOTION_CHANNELS.length) {
    const labels: Record<PromotionChannel, string> = en
      ? { WEB_DELIVERY: "Online delivery", WEB_PICKUP: "Online pickup", WEB_DINE_IN: "Online dine-in", POS: "Counter", TABLE: "Table service" }
      : { WEB_DELIVERY: "Web a domicilio", WEB_PICKUP: "Web recogida", WEB_DINE_IN: "Web en local", POS: "Mostrador", TABLE: "Servicio en sala" };
    parts.push(p.salesChannels.map(channel => labels[channel]).join(", "));
  } else if (p.channel) parts.push(p.channel === "DELIVERY" ? (en ? "for delivery" : "a domicilio") : en ? "for pickup" : "para recoger");
  if (p.minOrderCents > 0) parts.push(en ? `on orders from ${eur(p.minOrderCents)}` : `en pedidos desde ${eur(p.minOrderCents)}`);
  if (p.firstOrderOnly) parts.push(en ? "on your first order" : "en tu primer pedido");
  return parts.join(" · ");
}

// ── Tarjeta de fidelidad ────────────────────────────────────────────────

export type RewardSlot = { label: string; categoryIds: string[] };
export type LoyaltyRule = { active: boolean; ordersRequired: number; rewardName: string; rewardSlots: RewardSlot[]; maxRewardCents: number | null };

export function parseSlots(raw: unknown): RewardSlot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => {
      const r = (s ?? {}) as Record<string, unknown>;
      return {
        label: typeof r.label === "string" ? r.label.trim() : "",
        categoryIds: Array.isArray(r.categoryIds) ? r.categoryIds.filter((c): c is string => typeof c === "string") : [],
      };
    })
    .filter((s) => s.label && s.categoryIds.length);
}

// Sellos acumulados desde el último premio. `paidOrders` = pedidos válidos sin
// premio desde que empezó la tarjeta; `rewards` = pedidos válidos con premio.
// El premio llega en el pedido nº N: hacen falta N−1 sellos.
export function loyaltyProgress(rule: Pick<LoyaltyRule, "ordersRequired">, paidOrders: number, rewards: number) {
  const needed = Math.max(rule.ordersRequired - 1, 1);
  const stamps = Math.max(paidOrders - rewards * needed, 0);
  return { stamps: Math.min(stamps, needed), needed, rewardAvailable: stamps >= needed };
}

export type CartLine = { key: string; productId?: string; categoryId: string | null; unitBaseCents: number; quantity: number };

// Qué productos del carrito salen gratis: en cada hueco, el más caro de sus
// categorías (solo el precio base; los extras se cobran), con el tope si lo hay.
export function rewardDiscount(rule: Pick<LoyaltyRule, "rewardSlots" | "maxRewardCents">, lines: CartLine[]): { discountCents: number; matched: string[]; missing: string[] } {
  const used = new Map<string, number>(); // unidades ya regaladas por línea
  let total = 0;
  const matched: string[] = [];
  const missing: string[] = [];
  for (const slot of rule.rewardSlots) {
    const pick = lines
      .filter((l) => l.categoryId && slot.categoryIds.includes(l.categoryId) && (used.get(l.key) ?? 0) < l.quantity)
      .sort((a, b) => b.unitBaseCents - a.unitBaseCents)[0];
    if (!pick) {
      missing.push(slot.label);
      continue;
    }
    used.set(pick.key, (used.get(pick.key) ?? 0) + 1);
    total += pick.unitBaseCents;
    matched.push(slot.label);
  }
  const capped = rule.maxRewardCents != null ? Math.min(total, rule.maxRewardCents) : total;
  return { discountCents: capped, matched, missing };
}

// "Bocadillo y Bebida" a partir de los huecos.
export function joinLabels(labels: string[]): string {
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} y ${labels[labels.length - 1]}` : labels[0] ?? "";
}

// Desglose del descuento de un pedido para el panel y la confirmación.
export function discountLines(o: {
  discountCents: number;
  promotionDiscountCents?: number;
  loyaltyDiscountCents?: number;
  coupon?: { code: string } | null;
  promotion?: { name: string } | null;
}): { label: string; cents: number }[] {
  const loyalty = o.loyaltyDiscountCents ?? 0;
  const promo = o.promotionDiscountCents ?? 0;
  const coupon = o.discountCents - loyalty - promo;
  const lines: { label: string; cents: number }[] = [];
  if (loyalty > 0) lines.push({ label: "🎁 Premio de fidelidad", cents: loyalty });
  if (promo > 0) lines.push({ label: `🏷️ ${o.promotion?.name ?? "Promoción"}`, cents: promo });
  if (coupon > 0) lines.push({ label: `Cupón ${o.coupon?.code ?? ""}`.trim(), cents: coupon });
  return lines;
}
