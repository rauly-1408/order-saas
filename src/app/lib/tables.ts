// Mesas: cuentas abiertas por mesa a las que se añaden rondas hasta cobrarlas.
// Una cuenta es un pedido en estado OPEN con tableId; al cobrarla pasa a
// DELIVERED y pagado, con su factura simplificada (VeriFactu) como cualquier
// cobro de la Caja. Ver docs/MESAS.md
import { Prisma } from "@prisma/client";
import { isPosDrink, readPosGrouping } from "./posCategoryGroups";
import { splitPromotion } from "./promotionSplit";
import { bestPromotion, promotionLiveAt, type PromotionChannel } from "@/app/lib/promotions";
import { tenantTimeZone, wallClockIn } from "@/app/lib/time";
import { prisma } from "@/app/lib/prisma";
import { collaboratorByCode, collaboratorDiscountCents, commissionCents } from "@/app/lib/collaborators";
import { applyStockDeltas, orderConsumption, type ConsumptionItem, perOrderConsumables } from "@/app/lib/inventory";

type Tx = Prisma.TransactionClient;

export class TableError extends Error {}

export type PayMethod = "CASH" | "CARD_TERMINAL" | "BIZUM";
export const PAY_METHODS: readonly PayMethod[] = ["CASH", "CARD_TERMINAL", "BIZUM"];
export const MAX_GUESTS = 50;
// Producto libre de una cuenta (no está en la carta): las líneas lo llevan como productId.
export const CUSTOM_PRODUCT_ID = "LIBRE";
export const MAX_TABLES_PER_STORE = 200;

// ─── Cálculos puros (probados en lib/__tests__/tables.test.ts) ─────────────

// Parte de una línea que se cobra aparte: el importe proporcional a las
// unidades, sin céntimos perdidos (lo que queda en la línea es el resto exacto).
export function splitLineAmounts(line: { quantity: number; totalCents: number; discountCents: number }, units: number): { movedTotal: number; movedDiscount: number } {
  if (!Number.isInteger(units) || units < 1 || units > line.quantity) throw new TableError("Cantidad no válida");
  if (units === line.quantity) return { movedTotal: line.totalCents, movedDiscount: line.discountCents };
  return {
    movedTotal: Math.round((line.totalCents * units) / line.quantity),
    movedDiscount: Math.round((line.discountCents * units) / line.quantity),
  };
}

// Dividir a partes iguales: lo que paga cada uno (los céntimos que sobran, a los primeros).
export function equalShares(totalCents: number, people: number): number[] {
  const n = Math.max(1, Math.min(Math.floor(people), 50));
  const base = Math.floor(totalCents / n);
  const rest = totalCents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

// Nombres para crear varias mesas de golpe: «1–10» o con prefijo («T1–T6»).
export function tableNames(prefix: string, from: number, to: number): string[] {
  const a = Math.max(1, Math.floor(from));
  const b = Math.min(Math.floor(to), a + 99);
  if (!(b >= a)) return [];
  const p = prefix.trim().slice(0, 12);
  return Array.from({ length: b - a + 1 }, (_, i) => `${p}${a + i}`);
}

// ─── Base de datos ──────────────────────────────────────────────────────────

// Colaborador de la mesa (guía turístico, hotel…): su descuento va a toda la
// cuenta y su comisión sobre lo que se cobra. Ver docs/COLABORADORES.md
type CollabTerms = { id: string; commissionPct: number; discountPct: number } | null;
async function collabTerms(tx: Tx, collaboratorId: string | null): Promise<CollabTerms> {
  if (!collaboratorId) return null;
  return tx.collaborator.findUnique({ where: { id: collaboratorId }, select: { id: true, commissionPct: true, discountPct: true } });
}
function withCollab(subtotal: number, terms: CollabTerms) {
  const off = terms ? collaboratorDiscountCents(subtotal, terms.discountPct) : 0;
  const total = subtotal - off;
  return { subtotalCents: subtotal, discountCents: off, collaboratorDiscountCents: off, totalCents: total, commissionCents: terms ? commissionCents(total, terms.commissionPct) : 0 };
}

// Totales de la cuenta a partir de sus líneas (nunca sumando a ojo). Devuelve lo que se cobra.
async function recompute(tx: Tx, orderId: string): Promise<number> {
  const lines = await tx.orderLine.findMany({ where: { orderId } });
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { tablePromotionLocked: true, promotionDiscountCents: true, collaboratorId: true, tenantId: true, tenant: { select: { settings: true, addons: true } } } });
  const subtotal = lines.reduce((sum, line) => sum + line.totalCents, 0);
  const terms = await collabTerms(tx, order.collaboratorId);
  const t = withCollab(subtotal, terms);
  if (order.tablePromotionLocked) {
    if (order.promotionDiscountCents > subtotal) throw new TableError("El descuento pendiente supera la cuenta");
    const total = subtotal - order.promotionDiscountCents;
    await tx.order.update({ where: { id: orderId }, data: { subtotalCents: subtotal, discountCents: order.promotionDiscountCents, collaboratorDiscountCents: 0, totalCents: total, commissionCents: terms ? commissionCents(total, terms.commissionPct) : 0, feesCents: 0 } });
    return total;
  }
  const now = new Date();
  const clock = wallClockIn(tenantTimeZone(order.tenant.settings), now);
  const promos = order.tenant.addons.includes("RETENTION") ? await tx.promotion.findMany({ where: { tenantId: order.tenantId, active: true }, orderBy: { createdAt: "asc" } }) : [];
  const rules = promos.map(p => ({ ...p, salesChannels: p.salesChannels as PromotionChannel[] })).filter(p => promotionLiveAt(p, now, clock));
  const promo = bestPromotion(rules, { subtotalCents: subtotal, feesCents: 0, channel: "TAKEAWAY", salesChannel: "TABLE", firstOrder: null, lines: lines.filter(l => !l.courtesy).map(l => ({ key: l.id, productId: l.productId, categoryId: null, unitBaseCents: l.basePriceCents, quantity: l.quantity })) });
  const winner = promo && promo.discountCents > t.discountCents ? promo : null;
  if (winner) {
    t.discountCents = winner.discountCents;
    t.collaboratorDiscountCents = 0;
    t.totalCents = subtotal - winner.discountCents;
    t.commissionCents = terms ? commissionCents(t.totalCents, terms.commissionPct) : 0;
  }
  await tx.order.update({ where: { id: orderId }, data: { ...t, feesCents: 0, promotionId: winner?.promotion.id ?? null, promotionDiscountCents: winner?.discountCents ?? 0 } });
  return t.totalCents;
}

// «Vienen de parte de…»: el código que dicen en la mesa (guía, hotel…). Su
// descuento se aplica a la cuenta y su comisión cuenta al cobrar. Código vacío = quitarlo.
export async function setTableCollaborator(tenantId: string, orderId: string, code: string): Promise<{ totalCents: number; collaborator: { name: string; code: string; discountPct: number } | null }> {
  const found = code.trim() ? await collaboratorByCode(tenantId, code) : null;
  if (code.trim() && !found) throw new TableError("Ese código de colaborador no existe o está en pausa");
  return prisma.$transaction(async (tx) => {
    const locked = await lockOpen(tx, orderId, tenantId);
    if (locked.tablePromotionLocked) throw new TableError("Cobra el resto de la cuenta antes de modificar productos o descuentos.");
    await tx.order.update({ where: { id: orderId }, data: { collaboratorId: found?.id ?? null } });
    const totalCents = await recompute(tx, orderId);
    const c = found ? await tx.collaborator.findUniqueOrThrow({ where: { id: found.id }, select: { name: true, code: true, discountPct: true } }) : null;
    return { totalCents, collaborator: c };
  });
}

// Bloquea la cuenta mientras se le añade, quita o cobra algo: dos camareros a la
// vez no se pisan (el segundo espera y ve lo que hizo el primero).
async function lockOpen(tx: Tx, orderId: string, tenantId: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({ where: { id: orderId }, include: { table: { select: { name: true } } } });
  if (!order || order.tenantId !== tenantId || !order.tableId) throw new TableError("Cuenta no encontrada");
  if (order.status !== "OPEN") throw new TableError("Esta mesa ya se ha cobrado o cerrado");
  return order;
}

async function nextOrderNumber(tx: Tx, tenantId: string): Promise<number> {
  const agg = await tx.order.aggregate({ where: { tenantId }, _max: { orderNumber: true } });
  return (agg._max.orderNumber ?? 0) + 1;
}

// Reintenta si dos pedidos cogen el mismo número a la vez.
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const collision = err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2034" || (err.code === "P2002" && String(err.meta?.target ?? "").includes("orderNumber")));
      if (!collision || attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 30));
    }
  }
}

// Cuenta abierta que ocupa una mesa: la suya (tableId) o en la que está junta.
export function openOn(tableId: string) {
  return { status: "OPEN" as const, OR: [{ tableId }, { joinedTableIds: { has: tableId } }] };
}

// Mesas libres para juntar: activas, del mismo local y sin cuenta (ni propia ni junta).
async function checkFree(tx: Tx, tenantId: string, storeId: string, ids: string[]) {
  if (!ids.length) return [];
  const tables = await tx.diningTable.findMany({ where: { id: { in: ids }, tenantId, storeId, isActive: true }, select: { id: true, name: true } });
  if (tables.length !== new Set(ids).size) throw new TableError("Alguna de esas mesas no existe o es de otro local");
  for (const t of tables) {
    if (await tx.order.findFirst({ where: { tenantId, ...openOn(t.id) }, select: { id: true } })) throw new TableError(`La mesa ${t.name} ya está ocupada`);
  }
  return tables;
}

// Candado por local al ocupar mesas: dos camareros no juntan la misma mesa a la vez.
const lockStoreTables = (tx: Tx, storeId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"mesas:" + storeId}))`;

// Abre la cuenta de una mesa libre. joined: otras mesas libres que van en la
// misma cuenta (una reserva en una combinación de mesas).
export async function openTable(tenantId: string, tableId: string, guests: number, userId: string, currency: string, joined: string[] = []) {
  const table = await prisma.diningTable.findUnique({ where: { id: tableId } });
  if (!table || table.tenantId !== tenantId || !table.isActive) throw new TableError("Mesa no encontrada");
  const g = Math.max(1, Math.min(Math.floor(guests) || 1, MAX_GUESTS));
  const extra = [...new Set(joined.filter((id) => id !== tableId))];
  try {
    return await withRetry(() =>
      prisma.$transaction(async (tx) => {
        await lockStoreTables(tx, table.storeId);
        const busy = await tx.order.findFirst({ where: { tenantId, ...openOn(tableId) }, select: { id: true } });
        if (busy) throw new TableError(`La mesa ${table.name} ya está abierta`);
        await checkFree(tx, tenantId, table.storeId, extra);
        return tx.order.create({
          data: {
            tenantId,
            storeId: table.storeId,
            orderNumber: await nextOrderNumber(tx, tenantId),
            channel: "TAKEAWAY",
            dineIn: true,
            source: "TABLE",
            status: "OPEN",
            paymentMethod: "IN_STORE",
            paymentStatus: "UNPAID",
            customerName: `Mesa ${table.name}`,
            customerPhone: "",
            currency,
            estimatedReadyAt: new Date(),
            tableId,
            joinedTableIds: extra,
            guests: g,
            createdByUserId: userId,
          },
        });
      })
    );
  } catch (err) {
    // El índice único «una cuenta abierta por mesa» frena al segundo camarero.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && String(err.meta?.target ?? "").includes("tableId")) throw new TableError(`La mesa ${table.name} ya está abierta`);
    throw err;
  }
}

// Añade una ronda ya valorada (priceOrderItems) y descuenta su stock.
export async function addRound(
  tenantId: string,
  orderId: string,
  lines: Prisma.OrderLineCreateWithoutOrderInput[],
  consumption: ConsumptionItem[],
  userId: string,
  takeaway: { productId: string; quantity: number }[] = [] // líneas para llevar: su packaging (módulo Costes)
): Promise<{ round: number; totalCents: number }> {
  return prisma.$transaction(async (tx) => {
    const locked = await lockOpen(tx, orderId, tenantId);
    if (locked.tablePromotionLocked) throw new TableError("Cobra el resto de la cuenta antes de modificar productos o descuentos.");
    const last = await tx.orderLine.aggregate({ where: { orderId }, _max: { round: true } });
    const round = (last._max.round ?? 0) + 1;
    const [tenant, products] = await Promise.all([
      tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }),
      tx.product.findMany({
        where: { tenantId, id: { in: lines.map((line) => line.productId) } },
        select: { id: true, category: { select: { id: true, name: true, slug: true } } },
      }),
    ]);
    const grouping = readPosGrouping(tenant?.settings);
    const drinks = new Set(products.filter(({ category }) => isPosDrink(category, grouping)).map(({ id }) => id));
    const servedAt = new Date();
    for (const line of lines) {
      await tx.orderLine.create({ data: {
        ...line, round, addedByUserId: userId, order: { connect: { id: orderId } },
        ...(drinks.has(line.productId) && { readyAt: servedAt, servedAt }),
      } });
    }
    if (consumption.length || takeaway.length) {
      const used = consumption.length ? await orderConsumption(tx, tenantId, consumption) : new Map<string, number>();
      if (takeaway.length) for (const [id, q] of await perOrderConsumables(tx, tenantId, "TAKEAWAY", takeaway)) used.set(id, (used.get(id) ?? 0) + q);
      if (used.size) await applyStockDeltas(tx, tenantId, new Map([...used].map(([id, q]) => [id, -q])), "ORDER", { orderId, note: `Ronda ${round}` });
    }
    const totalCents = await recompute(tx, orderId);
    return { round, totalCents };
  });
}

// Anula una línea ya enviada (solo el gerente). El stock no vuelve: en cocina
// puede estar hecho; la comanda de anulación avisa para que no lo preparen.
export async function voidLine(tenantId: string, orderId: string, lineId: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockOpen(tx, orderId, tenantId);
    if (locked.tablePromotionLocked) throw new TableError("Cobra el resto de la cuenta antes de modificar productos o descuentos.");
    const line = await tx.orderLine.findUnique({ where: { id: lineId } });
    if (!line || line.orderId !== orderId) throw new TableError("Esa línea ya no está en la cuenta");
    await tx.orderLine.delete({ where: { id: lineId } });
    const totalCents = await recompute(tx, orderId);
    return { line, totalCents };
  });
}

export async function inviteTableRound(tenantId: string, orderId: string, userId: string, round: number, expectedCents: number, reason: string) {
  return prisma.$transaction(async tx => {
    const order = await lockOpen(tx, orderId, tenantId);
    if (order.tablePromotionLocked) throw new TableError("Cobra el resto antes de modificar los descuentos de una cuenta con un cobro parcial.");
    const lines = await tx.orderLine.findMany({ where: { orderId, round } });
    if (!lines.length) throw new TableError("Esa ronda ya no está en la cuenta");
    if (lines.every(line => line.courtesy)) return { totalCents: order.totalCents, alreadyInvited: true };
    const roundCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
    if (!roundCents || roundCents !== expectedCents) throw new TableError("El importe de la ronda cambió. Revisa la cuenta e inténtalo de nuevo.");

    await tx.$executeRaw`UPDATE "OrderLine" SET "discountCents" = "discountCents" + "totalCents",
      "totalCents" = 0, "courtesy" = true, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "orderId" = ${orderId} AND "round" = ${round}`;
    const totalCents = await recompute(tx, orderId);
    await tx.employeeOperation.create({ data: {
      tenantId, storeId: order.storeId, employeeId: userId, action: "TABLE_ROUND_COURTESY", targetId: orderId,
      details: { round, orderNumber: order.orderNumber, reason, roundCents, balanceBeforeCents: order.totalCents, balanceAfterCents: totalCents },
    } });
    return { totalCents, alreadyInvited: false };
  });
}

export async function closeCourtesyTable(tenantId: string, orderId: string, userId: string) {
  return prisma.$transaction(async tx => {
    const order = await lockOpen(tx, orderId, tenantId);
    const invited = await tx.orderLine.count({ where: { orderId, courtesy: true } });
    if (!invited || await recompute(tx, orderId) !== 0) throw new TableError("La cuenta tiene que estar a cero e incluir una cortesía para cerrarla sin pago.");
    await tx.order.update({ where: { id: orderId }, data: { status: "DELIVERED", billRequestedAt: null } });
    await tx.employeeOperation.create({ data: {
      tenantId, storeId: order.storeId, employeeId: userId, action: "TABLE_COURTESY_CLOSE", targetId: orderId,
    } });
  });
}

export async function requestBill(tenantId: string, orderId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOpen(tx, orderId, tenantId);
    const lines = await tx.orderLine.count({ where: { orderId } });
    if (!lines) throw new TableError("La cuenta está vacía");
    await tx.order.update({ where: { id: orderId }, data: { billRequestedAt: new Date() } });
    return order;
  });
}

// Cobra la cuenta entera o solo unas unidades (cuenta por separado). Lo cobrado
// por separado va a un pedido propio, ya pagado, con su factura. Devuelve el
// pedido cobrado y si la mesa queda libre.
import { CashClosedError, cashSessionForPayment } from "./cashRegister";

export async function payTable(
  tenantId: string,
  orderId: string,
  opts: { method: PayMethod; cashTenderedCents: number | null; units: { lineId: string; qty: number }[] | null; userId: string; cashPartCents?: number; requestId?: string | null; storeId?: string | null }
): Promise<{ paidOrderId: string; orderNumber: number | null; totalCents: number; closed: boolean }> {
  return withRetry(() =>
    prisma.$transaction(async (tx) => {
      const cash = opts.storeId ? await cashSessionForPayment(tx, tenantId, opts.storeId) : null;
      if (opts.requestId) {
        const previous = await tx.order.findUnique({ where: { tenantId_cashRequestId: { tenantId, cashRequestId: opts.requestId } } });
        if (previous) return { paidOrderId: previous.id, orderNumber: previous.orderNumber, totalCents: previous.totalCents, closed: previous.id === orderId };
      }
      if (!cash) throw new CashClosedError();
      const order = await lockOpen(tx, orderId, tenantId);
      if (order.storeId !== opts.storeId) throw new TableError("La cuenta corresponde a otro local");
      const lines = await tx.orderLine.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
      if (!lines.length) throw new TableError("La cuenta está vacía");
      const byId = new Map(lines.map((l) => [l.id, l]));

      // ¿Por separado? Solo si no se cobra todo.
      const picks = new Map<string, number>();
      for (const u of opts.units ?? []) {
        const l = byId.get(u.lineId);
        if (!l) throw new TableError("Algo de la cuenta ha cambiado. Vuelve a elegir.");
        if (!Number.isInteger(u.qty) || u.qty < 1) continue;
        picks.set(l.id, Math.min((picks.get(l.id) ?? 0) + u.qty, l.quantity));
      }
      if (opts.units && !picks.size) throw new TableError("Elige qué se cobra");
      const all = lines.every((l) => picks.get(l.id) === l.quantity);
      const paidAt = new Date();
      const paid = { cashSessionId: cash.id, cashRequestId: opts.requestId, paymentStatus: "PAID" as const, paymentMethod: opts.method, paidAt, status: "DELIVERED" as const };
      // Pago mixto: parte en efectivo (lo entregado cubre esa parte) y el resto con el método elegido.
      const cashPart = opts.method === "CASH" ? 0 : Math.max(0, opts.cashPartCents ?? 0);
      const checkCash = (total: number) => {
        if (cashPart && cashPart >= total) throw new TableError("La parte en efectivo tiene que ser menor que el total");
        const due = opts.method === "CASH" ? total : cashPart;
        if (opts.cashTenderedCents != null && opts.cashTenderedCents < due) throw new TableError("El efectivo entregado no llega");
      };

      const recordCollection = (id: string) => tx.employeeOperation.create({ data: {
        tenantId, storeId: order.storeId, employeeId: opts.userId, action: "ORDER_COLLECT", targetId: id,
      } });

      if (!picks.size || all) {
        const total = await recompute(tx, orderId);
        if (total === 0 && lines.some(line => line.courtesy)) throw new TableError("Esta cuenta está a cero. Usa Cerrar cuenta para finalizar la cortesía.");
        checkCash(total);
        const done = await tx.order.update({ where: { id: orderId }, data: { ...paid, cashTenderedCents: opts.cashTenderedCents, cashPartCents: cashPart } });
        await recordCollection(done.id);
        return { paidOrderId: done.id, orderNumber: done.orderNumber, totalCents: done.totalCents, closed: true };
      }

      // Repartir el descuento de forma persistente, sin duplicarlo al dividir.
      await recompute(tx, orderId);
      const current = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { promotionDiscountCents: true, promotionId: true, subtotalCents: true, tablePromotionLocked: true } });
      // Cuenta por separado: un pedido nuevo de la misma mesa con lo elegido.
      let total = 0;
      const moves: { line: (typeof lines)[number]; qty: number; movedTotal: number; movedDiscount: number }[] = [];
      for (const [id, qty] of picks) {
        const line = byId.get(id)!;
        const { movedTotal, movedDiscount } = splitLineAmounts(line, qty);
        moves.push({ line, qty, movedTotal, movedDiscount });
        total += movedTotal;
      }
      // La parte también lleva el descuento y la comisión del colaborador de la mesa.
      const terms = await collabTerms(tx, order.collaboratorId);
      const t = withCollab(total, terms);
      const allocation = current.tablePromotionLocked || current.promotionDiscountCents > 0 ? splitPromotion(current.subtotalCents, current.promotionDiscountCents, total) : null;
      if (allocation) {
        t.discountCents = allocation.paidDiscount;
        t.collaboratorDiscountCents = 0;
        t.totalCents = allocation.paidTotal;
        t.commissionCents = terms ? commissionCents(t.totalCents, terms.commissionPct) : 0;
      }
      if (t.totalCents === 0 && moves.some(({ line }) => line.courtesy)) throw new TableError("Selecciona productos pendientes de cobro.");
      checkCash(t.totalCents);
      const part = await tx.order.create({
        data: {
          tenantId,
          storeId: order.storeId,
          orderNumber: await nextOrderNumber(tx, tenantId),
          channel: "TAKEAWAY",
          dineIn: true,
          source: "TABLE",
          customerName: order.customerName,
          customerPhone: "",
          currency: order.currency,
          estimatedReadyAt: paidAt,
          tableId: order.tableId,
          createdByUserId: opts.userId,
          notes: `Parte de la cuenta nº ${order.orderNumber ?? "?"}`,
          ...t,
          promotionId: allocation ? current.promotionId : null,
          promotionDiscountCents: allocation?.paidDiscount ?? 0,
          collaboratorId: terms?.id ?? null,
          cashTenderedCents: opts.cashTenderedCents,
          cashPartCents: cashPart,
          ...paid,
        },
      });
      await recordCollection(part.id);
      for (const m of moves) {
        if (m.qty === m.line.quantity) {
          await tx.orderLine.update({ where: { id: m.line.id }, data: { orderId: part.id } });
        } else {
          await tx.orderLine.update({
            where: { id: m.line.id },
            data: { quantity: m.line.quantity - m.qty, totalCents: m.line.totalCents - m.movedTotal, discountCents: m.line.discountCents - m.movedDiscount },
          });
          await tx.orderLine.create({
            data: {
              orderId: part.id,
              productId: m.line.productId,
              productName: m.line.productName,
              quantity: m.qty,
              basePriceCents: m.line.basePriceCents,
              totalCents: m.movedTotal,
              discountCents: m.movedDiscount,
              courtesy: m.line.courtesy,
              modifiers: m.line.modifiers as Prisma.InputJsonValue,
              note: m.line.note,
              round: m.line.round,
              addedByUserId: m.line.addedByUserId,
            },
          });
        }
      }
      if (allocation) await tx.order.update({ where: { id: orderId }, data: { tablePromotionLocked: true, promotionDiscountCents: allocation.remainingDiscount } });
      await recompute(tx, orderId);
      return { paidOrderId: part.id, orderNumber: part.orderNumber, totalCents: t.totalCents, closed: false };
    })
  );
}

// Pasa la cuenta a otra mesa libre del mismo local.
// Nombre de la mesa durante el servicio («Cumpleaños», «Empresa Pérez»): va en el
// nombre del pedido, así sale en la comanda y en el ticket. Al cerrar la cuenta la
// mesa vuelve a su nombre de siempre (la mesa en sí no cambia). Vacío = quitarlo.
export const tableLabel = (customerName: string, tableName: string) => (customerName && customerName !== `Mesa ${tableName}` ? customerName : null);

export async function setTableLabel(tenantId: string, orderId: string, label: string) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOpen(tx, orderId, tenantId);
    const name = order.table?.name ?? "";
    await tx.order.update({ where: { id: orderId }, data: { customerName: label || `Mesa ${name}` } });
    return { label: label || null };
  });
}

// Juntar mesas: lo pedido en esta cuenta pasa a la cuenta de otra mesa ocupada
// (con sus rondas detrás de las de esa mesa, su stock y sus comensales) y esta
// mesa queda libre. No se puede si ya se cobró una parte por separado.
export async function joinTables(tenantId: string, fromOrderId: string, toTableId: string) {
  return prisma.$transaction(async (tx) => {
    const from = await lockOpen(tx, fromOrderId, tenantId);
    const target = await tx.order.findFirst({ where: { tenantId, ...openOn(toTableId) }, select: { id: true } });
    if (!target) throw new TableError("Esa mesa ya no está abierta");
    if (target.id === from.id) throw new TableError("Elige otra mesa");
    const to = await lockOpen(tx, target.id, tenantId);
    if (from.tablePromotionLocked || to.tablePromotionLocked) throw new TableError("Cobra el resto de la cuenta antes de juntar mesas.");
    if (to.storeId !== from.storeId) throw new TableError("Esa mesa es de otro local");
    const paid = await tx.order.count({ where: { tenantId, tableId: from.tableId, notes: `Parte de la cuenta nº ${from.orderNumber ?? "?"}`, status: "DELIVERED" } });
    if (paid) throw new TableError("Parte de esta cuenta ya está cobrada: cobra el resto antes de juntarla");
    const last = await tx.orderLine.aggregate({ where: { orderId: to.id }, _max: { round: true } });
    const offset = last._max.round ?? 0;
    await tx.$executeRaw`UPDATE "OrderLine" SET "orderId" = ${to.id}, "round" = "round" + ${offset} WHERE "orderId" = ${from.id}`;
    await tx.stockMovement.updateMany({ where: { tenantId, orderId: from.id }, data: { orderId: to.id } });
    if (from.guests) await tx.order.update({ where: { id: to.id }, data: { guests: (to.guests ?? 0) + from.guests } });
    await tx.order.update({
      where: { id: from.id },
      data: { status: "CANCELLED", cancelledBy: "RESTAURANT", notes: `Unida a la mesa ${to.table?.name ?? ""}`.trim(), subtotalCents: 0, discountCents: 0, collaboratorDiscountCents: 0, totalCents: 0, commissionCents: 0, promotionId: null, promotionDiscountCents: 0 },
    });
    const totalCents = await recompute(tx, to.id);
    return { orderId: to.id, tableId: toTableId, tableName: to.table?.name ?? "", totalCents };
  });
}

export async function moveTable(tenantId: string, orderId: string, toTableId: string) {
  const to = await prisma.diningTable.findUnique({ where: { id: toTableId } });
  if (!to || to.tenantId !== tenantId || !to.isActive) throw new TableError("Mesa no encontrada");
  try {
    return await prisma.$transaction(async (tx) => {
      const order = await lockOpen(tx, orderId, tenantId);
      if (to.storeId !== order.storeId) throw new TableError("Esa mesa es de otro local");
      if (to.id === order.tableId) return order;
      await lockStoreTables(tx, order.storeId);
      // A una mesa junta de esta misma cuenta: se cambian los papeles.
      const joined = order.joinedTableIds.includes(to.id) ? order.joinedTableIds.map((id) => (id === to.id ? order.tableId! : id)) : order.joinedTableIds;
      if (!order.joinedTableIds.includes(to.id)) {
        const busy = await tx.order.findFirst({ where: { tenantId, ...openOn(to.id) }, select: { id: true } });
        if (busy) throw new TableError(`La mesa ${to.name} está ocupada`);
      }
      return tx.order.update({ where: { id: orderId }, data: { tableId: to.id, joinedTableIds: joined, customerName: `Mesa ${to.name}` } });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new TableError(`La mesa ${to.name} está ocupada`);
    throw err;
  }
}

// Juntar una mesa libre a esta cuenta (llega más gente) o separarla otra vez.
export async function attachTable(tenantId: string, orderId: string, tableId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOpen(tx, orderId, tenantId);
    await lockStoreTables(tx, order.storeId);
    if (tableId === order.tableId || order.joinedTableIds.includes(tableId)) return { joinedTableIds: order.joinedTableIds };
    await checkFree(tx, tenantId, order.storeId, [tableId]);
    const joinedTableIds = [...order.joinedTableIds, tableId];
    await tx.order.update({ where: { id: order.id }, data: { joinedTableIds } });
    return { joinedTableIds };
  });
}

export async function detachTable(tenantId: string, orderId: string, tableId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOpen(tx, orderId, tenantId);
    const joinedTableIds = order.joinedTableIds.filter((id) => id !== tableId);
    await tx.order.update({ where: { id: order.id }, data: { joinedTableIds } });
    return { joinedTableIds };
  });
}
