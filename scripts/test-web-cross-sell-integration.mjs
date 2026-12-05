import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const origin = new URL(process.env.NORA_TEST_ORIGIN ?? "http://127.0.0.1:3119");
const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid.invalid/invalid");
const local = new Set(["127.0.0.1", "localhost", "[::1]"]);
assert(local.has(origin.hostname) && local.has(database.hostname), "Se requieren aplicación y PostgreSQL locales");
const db = new PrismaClient();
const slug = "cross-sell-e2e-" + Date.now();
const panel = "/api/admin/" + slug;
const cartId = randomUUID();
const token = randomBytes(24).toString("base64url");
const password = "gerente-pruebas-local";
const salt = randomBytes(16).toString("hex");
const cookies = new Map();

async function call(path, body, { method = body === undefined ? "GET" : "POST", bearer, status = 200 } = {}) {
  const response = await fetch(new URL(path, origin), {
    method,
    headers: {
      "Content-Type": "application/json", Origin: origin.origin,
      Cookie: [...cookies].map(([key, value]) => key + "=" + value).join("; "),
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(";");
    cookies.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  }
  const data = await (response.headers.get("content-type")?.includes("json") ? response.json() : response.text());
  assert.equal(response.status, status, path + " " + JSON.stringify(data).slice(0, 500));
  return data;
}

async function kitchenJobs(orderId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const jobs = await db.printJob.findMany({ where: { orderId, kind: "KITCHEN" }, orderBy: { printerId: "asc" } });
    if (jobs.length === 2) return jobs;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.fail("La comanda no llegó a ambas impresoras de prueba");
}

try {
  const tenant = await db.tenant.create({ data: {
    slug, name: "Restaurante de pruebas", addons: ["RETENTION"],
    settings: { printing: { agentToken: token, autoKitchen: true, printers: ["cocina", "barra"].map((id, i) => ({
      id, host: "192.168.10." + (10 + i), roles: i === 0 ? ["kitchen", "receipt"] : ["kitchen"], name: id,
    })) } },
  } });
  const store = await db.store.create({ data: { tenantId: tenant.id, name: "Arabial de pruebas" } });
  const north = await db.store.create({ data: { tenantId: tenant.id, name: "Norte de pruebas" } });
  const category = await db.category.create({ data: { tenantId: tenant.id, name: "Molletes", slug: "molletes" } });
  const drinks = await db.category.create({ data: { tenantId: tenant.id, name: "Bebidas", slug: "bebidas" } });
  const mollete = await db.product.create({ data: { tenantId: tenant.id, categoryId: category.id, name: "Mollete", slug: "mollete", basePriceCents: 700, onlinePriceCents: 800 } });
  const premium = await db.product.create({ data: { tenantId: tenant.id, categoryId: category.id, name: "Mollete especial", slug: "especial", basePriceCents: 1000 } });
  const drink = await db.product.create({ data: { tenantId: tenant.id, categoryId: drinks.id, name: "Refresco", slug: "refresco", basePriceCents: 250, onlinePriceCents: 280 } });
  const list = await db.priceList.create({ data: { tenantId: tenant.id, name: "Domicilio", channels: ["web"], prices: { [drink.id]: 330 } } });
  const email = slug + "@example.test";
  await db.user.create({ data: { tenantId: tenant.id, role: "TENANT_ADMIN", name: "Gerente", email, password: salt + ":" + scryptSync(password, salt, 64).toString("hex"), seesTakings: true } });
  await call("/api/auth/login", { tenant: slug, email, password });
  await call(panel + "/caja/sesion?store=" + store.id, { action: "open", floatCents: 0 });
  const config = panel + "/marketing-web/drink-suggestion";
  const rule = { enabled: true, eligibleCategoryId: category.id, drinkCategoryId: drinks.id, productId: drink.id, channels: ["TAKEAWAY", "DELIVERY"] };
  await call(config, { storeId: store.id, rule }, { method: "PUT" });
  const suggest = (action, changes = {}, options)  => call("/api/drink-suggestion/" + slug, { action, cartId, storeId: store.id, channel: "TAKEAWAY", productIds: [mollete.id], ...changes }, options);
  const pickup = (await suggest("quote")).suggestion;
  const delivery = (await suggest("quote", { channel: "DELIVERY" })).suggestion;
  assert.equal(pickup.unitPriceCents, 280);
  assert.equal(delivery.unitPriceCents, 330);
  assert.notEqual(pickup.id, delivery.id);
  assert.equal((await suggest("quote", { storeId: north.id })).suggestion, null);
  assert.equal((await suggest("quote", { productIds: [mollete.id, drink.id] })).suggestion, null);
  assert.equal((await suggest("quote", { productIds: [] })).suggestion, null);
  await call(config, { storeId: store.id, rule: { ...rule, channels: ["TAKEAWAY"] } }, { method: "PUT" });
  assert.equal((await suggest("quote", { channel: "DELIVERY" })).suggestion, null);
  await call(config, { storeId: store.id, rule }, { method: "PUT" });
  await db.product.update({ where: { id: drink.id }, data: { isAvailable: false } });
  await suggest("add", { suggestionId: pickup.id, expectedProductId: drink.id, priceCents: 280 }, { status: 409 });
  await db.product.update({ where: { id: drink.id }, data: { isAvailable: true } });
  await db.priceList.update({ where: { id: list.id }, data: { hidden: [drink.id] } });
  assert.equal((await suggest("quote", { channel: "DELIVERY" })).suggestion, null);
  await db.priceList.update({ where: { id: list.id }, data: { hidden: [] } });
  await Promise.all(["shown", "shown", "add", "add"].map(action => suggest(action, { suggestionId: pickup.id, expectedProductId: drink.id, priceCents: 280 })));
  await suggest("add", { channel: "DELIVERY", suggestionId: delivery.id, expectedProductId: drink.id, priceCents: 330 });
  assert.equal(await db.drinkSuggestion.count({ where: { storeId: store.id } }), 2);

  const items = (products) => products.map(productId => ({ productId, quantity: 1 }));
  const place = (lineItems, extra = {}) => call("/api/orders/" + slug, {
    customerName: "Prueba", customerPhone: "600000001", channel: "TAKEAWAY", storeId: store.id, paymentMethod: "IN_STORE", items: lineItems, ...extra,
  });
  const status = (orderId, body, expected = 200) => call("/api/orders/status/" + orderId, body, { method: "PATCH", status: expected });
  const pickupSale = await place(items([mollete.id, drink.id]), { drinkSuggestionId: pickup.id });
  const deliveredSale = await place(items([mollete.id, drink.id]), { channel: "DELIVERY", customerAddress: "Dirección ficticia", drinkSuggestionId: delivery.id });
  assert.equal(pickupSale.totalCents, 1080);
  assert.equal(deliveredSale.totalCents, 1030);
  const removed = await place(items([mollete.id]), { drinkSuggestionId: pickup.id });
  assert.equal(await db.drinkSuggestion.count({ where: { orderId: removed.orderId } }), 0);
  const repeated = await place(items([mollete.id, drink.id]), { drinkSuggestionId: pickup.id });
  assert.equal(await db.drinkSuggestion.count({ where: { orderId: repeated.orderId } }), 0);

  const [printed, failed] = await kitchenJobs(pickupSale.orderId);
  await kitchenJobs(deliveredSale.orderId);
  const ack = (job, ok, attempt) => call("/api/print/jobs", { id: job.id, ok, attempt, error: "Fallo simulado" }, { bearer: token });
  await ack(printed, true, 0);
  await ack(printed, false, 0);
  assert.equal((await db.printJob.findUniqueOrThrow({ where: { id: printed.id } })).status, "PRINTED");
  for (let i = 0; i < 5; i++) await ack(failed, false, i);
  const printUrl = panel + "/print/" + pickupSale.orderId;
  await call(printUrl, { kind: "KITCHEN", retryJobs: [printed.id, failed.id] });
  await call(printUrl, { kind: "KITCHEN", retryJobs: [printed.id, failed.id] });
  assert.deepEqual((await kitchenJobs(pickupSale.orderId)).map(j => j.status), ["PRINTED", "PENDING"]);
  await ack(failed, true, 0);

  await status(pickupSale.orderId, { paidWith: "CASH" });
  await status(pickupSale.orderId, { paidWith: "CASH" }, 400);
  await status(deliveredSale.orderId, { paidWith: "CASH" });
  const paidWhere = { storeId: store.id, order: { paymentStatus: "PAID", status: { not: "CANCELLED" } } };
  assert.equal((await db.drinkSuggestion.aggregate({ where: paidWhere, _sum: { attributedCents: true } }))._sum.attributedCents, 610);
  await status(deliveredSale.orderId, { status: "CANCELLED" });
  assert.equal((await db.drinkSuggestion.aggregate({ where: paidWhere, _sum: { attributedCents: true } }))._sum.attributedCents, 280);

  const dessert = await db.product.create({ data: { tenantId: tenant.id, categoryId: drinks.id, name: "Postre", slug: "postre", basePriceCents: 400 } });
  await call(config, { storeId: store.id, rule: { ...rule, productIds: [drink.id, dessert.id] } }, { method: "PUT" });
  const carouselCart = randomUUID();
  const carouselQuote = await suggest("quote", { cartId: carouselCart });
  assert.deepEqual(carouselQuote.suggestions.map(item => item.productId), [drink.id, dessert.id]);
  assert.deepEqual((await suggest("quote", { cartId: carouselCart, productIds: [mollete.id, drink.id] })).suggestions.map(item => item.productId), [dessert.id]);
  for (const product of carouselQuote.suggestions) {
    const event = { cartId: carouselCart, suggestionId: product.id, expectedProductId: product.productId, priceCents: product.unitPriceCents };
    await suggest("shown", event);
    await suggest("shown", event);
    await suggest("add", event);
  }
  const combined = await place(items([mollete.id, drink.id, dessert.id]), { drinkSuggestionIds: carouselQuote.suggestions.map(item => item.id) });
  await status(combined.orderId, { paidWith: "CASH" });
  const combinedAttribution = await db.drinkSuggestion.aggregate({ where: { ...paidWhere, orderId: combined.orderId }, _count: true, _sum: { attributedCents: true } });
  assert.equal(combinedAttribution._count, 2);
  assert.equal(combinedAttribution._sum.attributedCents, 680);
  assert.equal(await db.drinkSuggestion.count({ where: { cartId: carouselCart } }), 2);
  console.log("OK — carrusel ordenado, exclusión individual, vistas deduplicadas y dos productos atribuidos al mismo pedido");

  const table = await db.diningTable.create({ data: { tenantId: tenant.id, storeId: store.id, name: "Mesa 1" } });
  const tableOrder = await call(panel + "/mesas", { action: "open", tableId: table.id, round: { items: items([mollete.id]) }, requestId: randomUUID() });
  await kitchenJobs(tableOrder.orderId);
  const mesa = panel + "/mesas/" + tableOrder.orderId;
  assert.equal((await call(mesa)).order.totalCents, 700);
  await call(mesa, { action: "pay", method: "CASH", cashTenderedCents: 700, requestId: randomUUID() });
  const history = await call(panel + "/facturas?type=F2");
  assert(history.recent.some(row => row.orderId === tableOrder.orderId));
  assert(history.recent.some(row => row.orderId === pickupSale.orderId));
  assert((await call(printUrl + "?kind=RECEIPT&sale=1")).items.length > 0);
  const promotion = await db.promotion.create({ data: {
    tenantId: tenant.id, name: "Segunda unidad de prueba", kind: "SECOND_UNIT_PERCENT", value: 50,
    productIds: [mollete.id, premium.id], salesChannels: ["WEB_PICKUP"],
  } });
  for (const [quantities, discount] of [[[1, 1], 400], [[1, 2], 500], [[2, 2], 900], [[1, 2], 500]]) {
    const sale = await place([{ productId: mollete.id, quantity: quantities[0] }, { productId: premium.id, quantity: quantities[1] }]);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: sale.orderId } })).promotionDiscountCents, discount);
  }
  const differentChannel = await place(items([mollete.id, premium.id]), { channel: "DELIVERY", customerAddress: "Dirección ficticia" });
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: differentChannel.orderId } })).promotionDiscountCents, 0);
  await db.promotion.update({ where: { id: promotion.id }, data: { active: false } });

  await db.loyaltyProgram.create({ data: {
    tenantId: tenant.id, ordersRequired: 2, rewardName: "Bebida de prueba",
    rewardSlots: [{ label: "Bebida", categoryIds: [drinks.id] }],
  } });
  const phone = "600000002";
  const first = await place(items([mollete.id]), { customerPhone: phone });
  const stamps = async () => (await call("/api/perks/" + slug, { phone })).loyalty;
  assert.equal((await stamps()).stamps, 1);
  await status(first.orderId, { paidWith: "CASH" });
  await status(first.orderId, { paidWith: "CASH" }, 400);
  assert.equal((await stamps()).stamps, 1);
  const rewarded = await place(items([mollete.id, drink.id]), { customerPhone: phone });
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: rewarded.orderId } })).loyaltyDiscountCents, 280);
  assert.equal((await stamps()).rewardAvailable, false);
  await status(rewarded.orderId, { status: "CANCELLED" });
  assert.equal((await stamps()).rewardAvailable, true);
  const retried = await place(items([mollete.id, drink.id]), { customerPhone: phone });
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: retried.orderId } })).loyaltyDiscountCents, 280);
  console.log("OK — segunda unidad por pares y canal, sellos, canje, reintento y anulación");
  console.log("OK — recogida, domicilio, mesa, historial, fallos de impresión y atribución por canal");
  console.log("Restaurante local de pruebas:", slug);
} finally {
  await db.$disconnect();
}
