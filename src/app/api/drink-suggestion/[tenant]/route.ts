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
  const none = () => NextResponse.json({ suggestion: null });
  const rule = readDrinkRule(store?.drinkSuggestion);
  if (!store || !rule?.enabled || !rule.channels.includes(body.channel) || !(body.channel === "DELIVERY" ? store.deliveryEnabled : store.takeawayEnabled)) return none();

  const [deliveryList, products] = await Promise.all([
    body.channel === "DELIVERY"
      ? prisma.priceList.findFirst({ where: { tenantId: store.tenantId, channels: { has: "web" } }, select: { prices: true, hidden: true } })
      : null,
    prisma.product.findMany({
      where: { tenantId: store.tenantId, id: { in: [...body.productIds, rule.productId] } },
      select: { id: true, categoryId: true, isActive: true, isAvailable: true, stockOut: true, isCombo: true, translations: true, category: { select: { isActive: true } } },
    }),
  ]);
  if (body.channel === "DELIVERY" && !deliveryList) return none();
  const hidden = new Set(deliveryList?.hidden);
  const offered = (p: typeof products[number]) => p.isActive && p.isAvailable && !p.stockOut && p.category.isActive && !hidden.has(p.id);
  const drink = products.find(p => p.id === rule.productId);
  const cart = products.filter(p => body.productIds.includes(p.id));
  if (!drink || drink.isCombo || drink.categoryId !== rule.drinkCategoryId || !offered(drink)
    || !wantsDrink(rule, cart.map(p => p.categoryId), cart.some(p => p.categoryId === rule.eligibleCategoryId && offered(p)))) return none();

  const priced = await priceOrderItems(store.tenantId, [{ productId: drink.id, quantity: 1, optionIds: [] }], {
    online: !deliveryList,
    ...(deliveryList && { priceOverrides: readPrices(deliveryList.prices), hiddenProductIds: deliveryList.hidden }),
  });
  if ("error" in priced) return none();
  const id = createHash("sha256").update(JSON.stringify([store.id, body.cartId, body.channel])).digest("hex");
  if (body.action !== "quote" && (body.suggestionId !== id || body.expectedProductId !== drink.id || body.priceCents !== priced.subtotalCents)) {
    return NextResponse.json({ error: "La sugerencia ha cambiado" }, { status: 409 });
  }
  if (body.action !== "quote") {
    const addedAt = body.action === "add" ? new Date() : null;
    await prisma.drinkSuggestion.createMany({
      data: { id, storeId: store.id, channel: body.channel, productId: drink.id, addedAt },
      skipDuplicates: true,
    });
    if (addedAt) await prisma.$transaction([
      prisma.drinkSuggestion.updateMany({ where: { id, addedAt: null }, data: { addedAt } }),
      prisma.drinkSuggestion.updateMany({ where: { id, orderId: null, productId: { not: drink.id } }, data: { productId: drink.id } }),
    ]);
  }
  const lang = body.lang === "en" && enabledLangs(store.tenant.settings).includes("en") ? "en" : "es";
  const line = priced.linesCreate[0];
  return NextResponse.json({ suggestion: {
    id, productId: drink.id, name: tr(drink.translations, lang, "name", line.productName),
    unitPriceCents: priced.subtotalCents, optionIds: priced.consumption[0]?.optionIds ?? [], modifiers: line.modifiers ?? [],
  } });
}
