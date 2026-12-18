import { prisma } from "@/app/lib/prisma";
import { accessOf } from "@/app/lib/roles";
import { modifierLabels } from "@/app/lib/menuOptions";
import { defaultPosGroup, readPosGrouping, resolvePosGroup } from "@/app/lib/posCategoryGroups";
import { tableLabel } from "@/app/lib/tables";

// Pantalla de cocina (KDS): las comandas pendientes de preparar, de la tienda
// online, la Caja y las rondas de las mesas, en tarjetas. Cocina y barra ven
// solo las líneas de sus secciones de la carta (lo libre va a cocina); el
// gerente, encargado y caja eligen la vista. Ver docs/PANTALLA-COCINA.md

export type KitchenView = "COCINA" | "BARRA" | "TODO";
export type KitchenLine = { id: string; quantity: number; name: string; modifiers: string[]; note: string | null };
export type KitchenTicket = {
  key: string; // «order:<id>» o «round:<orderId>:<ronda>»
  kind: "order" | "round";
  orderId: string;
  round: number | null;
  title: string; // «Mesa 4 · Ronda 2» o «#118»
  subtitle: string; // «Cumpleaños · 4 pax» o «Para llevar · Marta»
  status: string; // pedido: CREATED | ACCEPTED | PREPARING; ronda: OPEN
  createdAt: string;
  doneAt?: string; // «Hechos»: cuándo se marcó listo
  lines: KitchenLine[];
};

// «Hechos»: lo marcado listo en las últimas 3 horas, para poder deshacerlo.
export const DONE_WINDOW_MS = 3 * 3_600_000;

type Who = { role: string; position?: string | null; stationCategoryIds?: string[] };

// Usa la misma clasificación que el TPV y limita los puestos a sus categorías.
async function stationFilter(tenantId: string, who: Who, view: KitchenView, productIds: string[]) {
  const roleStation = accessOf(who).station;
  const station = roleStation ?? (view === "TODO" ? null : view);
  if (!station) return { station, includes: () => true };

  const [tenant, products] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }),
    prisma.product.findMany({
      where: { tenantId, id: { in: [...new Set(productIds)] } },
      select: { id: true, category: { select: { id: true, name: true, slug: true } } },
    }),
  ]);
  const grouping = readPosGrouping(tenant?.settings);
  const categories = new Map(products.map((p) => [p.id, p.category]));
  const allowed = roleStation ? new Set(who.stationCategoryIds ?? []) : null;
  const includes = (productId: string) => {
    const category = categories.get(productId);
    if (!category) return station === "COCINA";
    const drink = defaultPosGroup(category).id === "drinks" || resolvePosGroup(category, grouping).id === "drinks";
    return (station === "BARRA") === drink && (!allowed || allowed.has(category.id));
  };
  return { station, includes };
}

// done = true → los «Hechos» (listos hace menos de 3 h), del más reciente al más antiguo.
export async function kitchenTickets(tenantId: string, storeId: string | null, who: Who, view: KitchenView, done = false): Promise<{ station: "COCINA" | "BARRA" | null; tickets: KitchenTicket[] }> {
  const byStore = storeId ? { storeId } : {};
  const since = new Date(Date.now() - DONE_WINDOW_MS);
  const [orders, tables] = await Promise.all([
    prisma.order.findMany({
      where: { tenantId, ...byStore, tableId: null, ...(done ? { status: "READY", updatedAt: { gte: since } } : { status: { in: ["CREATED", "ACCEPTED", "PREPARING"] }, OR: [{ kitchenAt: null }, { kitchenAt: { lte: new Date() } }] }) },
      orderBy: done ? { updatedAt: "desc" } : { createdAt: "asc" },
      take: 60,
      select: { id: true, orderNumber: true, status: true, channel: true, dineIn: true, customerName: true, createdAt: true, updatedAt: true, scheduledFor: true, items: { select: { id: true, productId: true, productName: true, quantity: true, modifiers: true, note: true, readyAt: true } } },
    }),
    prisma.order.findMany({
      where: { tenantId, ...byStore, tableId: { not: null }, status: "OPEN" },
      select: { id: true, customerName: true, guests: true, joinedTableIds: true, table: { select: { name: true } }, items: { where: done ? { readyAt: { gte: since } } : { readyAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, productId: true, productName: true, quantity: true, modifiers: true, note: true, round: true, createdAt: true, readyAt: true } } },
    }),
  ]);
  const productIds = [...orders, ...tables].flatMap((order) => order.items.map((item) => item.productId));
  const { station, includes: mine } = await stationFilter(tenantId, who, view, productIds);
  const line = (l: { id: string; quantity: number; productName: string; modifiers: unknown; note: string | null }): KitchenLine => ({ id: l.id, quantity: l.quantity, name: l.productName, modifiers: modifierLabels(l.modifiers), note: l.note });

  const tickets: KitchenTicket[] = [];
  for (const o of orders) {
    const lines = o.items.filter((l) => mine(l.productId)).map(line);
    if (!lines.length) continue;
    const how = o.channel === "DELIVERY" ? "A domicilio" : o.dineIn ? "Comer aquí" : "Para llevar";
    tickets.push({ key: `order:${o.id}`, kind: "order", orderId: o.id, round: null, title: `#${o.orderNumber ?? "?"}`, subtitle: [how, o.customerName].filter(Boolean).join(" · "), status: o.status, createdAt: (o.scheduledFor ?? o.createdAt).toISOString(), ...(done && { doneAt: o.updatedAt.toISOString() }), lines });
  }
  // Mesas juntas: la comanda dice «Mesa 1 + 2».
  const joinedIds = [...new Set(tables.flatMap((t) => t.joinedTableIds))];
  const joinedName = new Map((joinedIds.length ? await prisma.diningTable.findMany({ where: { id: { in: joinedIds } }, select: { id: true, name: true } }) : []).map((x) => [x.id, x.name]));
  for (const t of tables) {
    const rounds = new Map<number, typeof t.items>();
    for (const l of t.items) if (mine(l.productId)) rounds.set(l.round, [...(rounds.get(l.round) ?? []), l]);
    const main = t.table?.name ?? "";
    const name = [main, ...t.joinedTableIds.map((id) => joinedName.get(id) ?? "?")].join(" + ");
    for (const [round, ls] of rounds) {
      tickets.push({
        key: `round:${t.id}:${round}`,
        kind: "round",
        orderId: t.id,
        round,
        title: `Mesa ${name} · Ronda ${round}`,
        subtitle: [tableLabel(t.customerName, main), t.guests ? `${t.guests} pax` : null].filter(Boolean).join(" · "),
        status: "OPEN",
        createdAt: ls[0].createdAt.toISOString(),
        ...(done && { doneAt: new Date(Math.max(...ls.map((l) => l.readyAt?.getTime() ?? 0))).toISOString() }),
        lines: ls.map(line),
      });
    }
  }
  if (done) tickets.sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  else tickets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { station, tickets: done ? tickets.slice(0, 60) : tickets };
}

// Deshacer «Listo» (por error): la comanda vuelve a la pantalla.
// Ronda de mesa: sus líneas de esta pantalla marcadas en las últimas 3 h.
// Pedido (online o Caja): de «Listo» vuelve a «Preparando» si aún no se ha entregado.
export async function undoReady(tenantId: string, orderId: string, round: number | null, who: Who, view: KitchenView): Promise<{ ok: true } | { error: string }> {
  if (round == null) {
    const r = await prisma.order.updateMany({ where: { id: orderId, tenantId, tableId: null, status: "READY" }, data: { status: "PREPARING" } });
    return r.count ? { ok: true } : { error: "Ese pedido ya se ha entregado o ha cambiado: no se puede volver a cocina" };
  }
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId, status: "OPEN", tableId: { not: null } }, select: { items: { where: { round, servedAt: null, readyAt: { gte: new Date(Date.now() - DONE_WINDOW_MS) } }, select: { id: true, productId: true } } } });
  if (!order) return { error: "Esa mesa ya está cobrada o cerrada" };
  const { includes } = await stationFilter(tenantId, who, view, order.items.map((line) => line.productId));
  const lineIds = order.items.filter((line) => includes(line.productId)).map((line) => line.id);
  if (!lineIds.length) return { error: "No hay nada de esa ronda que volver a cocina" };
  await prisma.orderLine.updateMany({ where: { id: { in: lineIds }, servedAt: null }, data: { readyAt: null } });
  return { ok: true };
}

// «Listo» en una ronda de mesa: solo las líneas de esta pantalla (lo de barra
// sigue pendiente para barra). Devuelve cuántas líneas se marcaron.
export async function markRoundReady(tenantId: string, orderId: string, round: number, who: Who, view: KitchenView): Promise<number> {
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId, status: "OPEN", tableId: { not: null } }, select: { id: true, items: { where: { round, readyAt: null }, select: { id: true, productId: true } } } });
  if (!order) return 0;
  const { includes } = await stationFilter(tenantId, who, view, order.items.map((line) => line.productId));
  const lineIds = order.items.filter((line) => includes(line.productId)).map((line) => line.id);
  if (!lineIds.length) return 0;
  const r = await prisma.orderLine.updateMany({ where: { id: { in: lineIds }, readyAt: null }, data: { readyAt: new Date() } });
  return r.count;
}
