import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const families = [
  ["Bebida", /^(bebidas?|refrescos?)$/],
  ["Postre", /^postres?$/],
  ["Complemento", /^(complementos?|entrantes?)$/],
  ["Salsa", /^salsas?$/],
];
const normalize = name => name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const since = new Date(Date.now() - 90 * 86_400_000);
const apply = process.argv.includes("--aplicar");

async function configure(prisma) {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: "estafeten" }, select: { id: true } });
  const stores = await prisma.store.findMany({
    where: { tenantId: tenant.id, active: true, name: { contains: "Arabial", mode: "insensitive" } },
    select: { id: true, name: true, drinkSuggestion: true, takeawayEnabled: true, deliveryEnabled: true },
  });
  if (stores.length !== 1) throw new Error("Se requiere identificar un único local activo de Arabial.");
  const [store] = stores;
  const [categories, lines] = await Promise.all([
    prisma.category.findMany({
      where: { tenantId: tenant.id, isActive: true },
      select: { id: true, name: true, products: {
        where: { tenantId: tenant.id, isActive: true, isAvailable: true, isCombo: false, stockOut: false },
        select: { id: true, name: true },
      } },
    }),
    prisma.orderLine.groupBy({
      by: ["productId"],
      where: { courtesy: false, totalCents: { gt: 0 }, order: {
        storeId: store.id, tenantId: tenant.id, paymentStatus: "PAID",
        status: { not: "CANCELLED" }, paidAt: { gte: since },
      } },
      _sum: { quantity: true },
    }),
  ]);
  const units = new Map(lines.map(line => [line.productId, line._sum.quantity ?? 0]));
  const winners = families.map(([family, match]) => {
    const category = categories.filter(c => match.test(normalize(c.name)));
    const winner = category.flatMap(c => c.products)
      .map(product => ({ ...product, units: units.get(product.id) ?? 0 }))
      .filter(product => product.units > 0)
      .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, "es") || a.id.localeCompare(b.id))[0];
    return { family, winner };
  });
  console.table(winners.map(({ family, winner }) => ({ Familia: family, Producto: winner?.name ?? "Sin ventas verificables en carta", Unidades: winner?.units ?? 0 })));
  const trigger = categories.find(c => c.id === store.drinkSuggestion?.eligibleCategoryId)
    ?? categories.find(c => normalize(c.name) === "menus");
  const channels = ["TAKEAWAY", "DELIVERY"].filter(channel =>
    (channel === "TAKEAWAY" ? store.takeawayEnabled : store.deliveryEnabled)
    && (!Array.isArray(store.drinkSuggestion?.channels) || store.drinkSuggestion.channels.includes(channel)));
  if (!apply) return;
  if (!trigger || !channels.length || winners.some(({ winner }) => !winner)) {
    throw new Error("Faltan datos verificables, categoría de activación o canales. No se modificó la regla.");
  }
  await prisma.store.update({
    where: { id: store.id, tenantId: tenant.id },
    data: { drinkSuggestion: { enabled: true, eligibleCategoryId: trigger.id, productIds: winners.map(({ winner }) => winner.id), channels } },
  });
  console.log("Sugerencias activadas en", store.name, "para", channels.join(", "));
}

try {
  if (apply) await db.$transaction(configure, { isolationLevel: "Serializable" });
  else await configure(db);
} finally {
  await db.$disconnect();
}
