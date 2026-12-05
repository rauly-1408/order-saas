import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { rateLimit } from "@/app/lib/rateLimit";
import { priceOrderItems } from "@/app/lib/orderPricing";
import { readPrices } from "@/app/lib/priceLists";
import { readDrinkRule, wantsDrink } from "@/app/lib/drinkSuggestion";
import { enabledLangs, tr } from "@/app/lib/i18n";

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const limited = await rateLimit(req, "drink-suggestion", 90, 60);
  if (limited) return limited;
  const { tenant } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.storeId !== "string" || typeof body.cartId !== "string"
    || !/^[0-9a-f-]{36}$/i.test(body.cartId) || !["quote", "shown", "add"].includes(body.action)
    || (body.channel !== "DELIVERY" && body.channel !== "TAKEAWAY")
    || !Array.isArray(body.productIds) || body.productIds.length > 200
    || !body.productIds.every((id: unknown) => typeof id === "string" && id.length <= 100)) {
    return NextResponse.json({ error: "Carrito no válido" }, { status: 400 });
  }
  const store = await prisma.store.findFirst({
    where: { id: body.storeId, active: true, tenant: { slug: tenant } },
    select: { id: true, tenantId: true, drinkSuggestion: true, deliveryEnabled: true, takeawayEnabled: true, tenant: { select: { settings: true } } },
  });
  const none = () => NextResponse.json({ suggestion: null, suggestions: [] });
  const rule = readDrinkRule(store?.drinkSuggestion);
  if (!store || !rule?.enabled || !rule.channels.includes(body.channel) || !(body.channel === "DELIVERY" ? store.deliveryEnabled : store.takeawayEnabled)) return none();

  const selectedIds = rule.productIds ?? [rule.productId];
  const [deliveryList, products] = await Promise.all([
    body.channel === "DELIVERY"
      ? prisma.priceList.findFirst({ where: { tenantId: store.tenantId, channels: { has: "web" } }, select: { prices: true, hidden: true } })
      : null,
    prisma.product.findMany({
      where: { tenantId: store.tenantId, id: { in: [...body.productIds, ...selectedIds] } },
      select: { id: true, categoryId: true, isActive: true, isAvailable: true, stockOut: true, isCombo: true, imageUrl: true, translations: true, category: { select: { isActive: true } } },
    }),
  ]);
  if (body.channel === "DELIVERY" && !deliveryList) return none();
  const hidden = new Set(deliveryList?.hidden);
  const offered = (p: typeof products[number]) => p.isActive && p.isAvailable && !p.stockOut && p.category.isActive && !hidden.has(p.id);
  const cart = products.filter(p => body.productIds.includes(p.id));
  const eligibleCategories = new Set(rule.eligibleCategoryIds ?? [rule.eligibleCategoryId]);
  const eligible = cart.some(p => eligibleCategories.has(p.categoryId) && offered(p));
  if (!eligible || (!rule.productIds && !wantsDrink(rule, cart.map(p => p.categoryId), eligible))) return none();
  const ids = body.action === "quote" ? selectedIds : selectedIds.filter(id => id === body.expectedProductId);
  const lang = body.lang === "en" && enabledLangs(store.tenant.settings).includes("en") ? "en" : "es";
  const suggestions = (await Promise.all(ids.map(async productId => {
    const product = products.find(p => p.id === productId);
    if (!product || product.isCombo || !offered(product) || body.productIds.includes(productId)
      || (!rule.productIds && product.categoryId !== rule.drinkCategoryId)) return null;
    const priced = await priceOrderItems(store.tenantId, [{ productId, quantity: 1, optionIds: [] }], {
      online: !deliveryList,
      ...(deliveryList && { priceOverrides: readPrices(deliveryList.prices), hiddenProductIds: deliveryList.hidden }),
    });
    if ("error" in priced) return null;
    const parts = [store.id, body.cartId, body.channel];
    if (rule.productIds) parts.push(productId);
    const id = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
    const line = priced.linesCreate[0];
    return { id, productId, imageUrl: product.imageUrl, name: tr(product.translations, lang, "name", line.productName),
      unitPriceCents: priced.subtotalCents, optionIds: priced.consumption[0]?.optionIds ?? [], modifiers: line.modifiers ?? [] };
  }))).filter(item => item !== null);
  const suggestion = suggestions[0] ?? null;
  if (body.action !== "quote") {
    if (!suggestion || body.suggestionId !== suggestion.id || body.priceCents !== suggestion.unitPriceCents) {
      return NextResponse.json({ error: "La sugerencia ha cambiado" }, { status: 409 });
    }
    const { id, productId } = suggestion;
    const addedAt = body.action === "add" ? new Date() : null;
    await prisma.drinkSuggestion.createMany({
      data: { id, storeId: store.id, cartId: body.cartId, channel: body.channel, productId, addedAt },
      skipDuplicates: true,
    });
    if (addedAt) await prisma.drinkSuggestion.updateMany({
      where: { id, addedAt: null, productId }, data: { addedAt },
    });
  }
  return NextResponse.json({ suggestion, suggestions });
}
