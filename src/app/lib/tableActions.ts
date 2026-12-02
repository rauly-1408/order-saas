import { NextResponse, after } from "next/server";
import { CashClosedError } from "./cashRegister";
import { employeeOperation } from "@/app/lib/employeeAudit";
import type { SessionPayload } from "@/app/lib/session";
import { prisma } from "@/app/lib/prisma";
import { accessOf, canManageTenant } from "@/app/lib/roles";
import { once, requestIdOf } from "@/app/lib/idempotency";
import { prepareRound, roundHasDiscount, type CustomInput } from "@/app/lib/tableRound";
import type { OrderLineInput } from "@/app/lib/orderPricing";
import { enqueueTablePrint, printTablePayment, readPrinting } from "@/app/lib/printing";
import { issueInvoiceSafe } from "@/app/lib/verifactu";
import { cancelOrder } from "@/app/lib/cancelOrder";
import { notifyCollaboratorSale } from "@/app/lib/push";
import { PAY_METHODS, addRound, attachTable, closeCourtesyTable, detachTable, inviteTableRound, joinTables, moveTable, payTable, requestBill, setTableCollaborator, setTableLabel, voidLine, type PayMethod } from "@/app/lib/tables";

// Acciones sobre la cuenta de una mesa (ronda, anular, cuenta, cobrar, cambiar
// de mesa, cerrar, colaborador). Las usan POST /mesas/[orderId] y, para lo
// guardado sin conexión en una mesa abierta sin conexión, POST /mesas
// { action: "table", tableId, op }. Ronda, cuenta, cobro y cambio de mesa
// llevan `requestId`: si llegan dos veces no se duplican. Ver docs/MESAS.md

export const partNote = (n: number | null) => `Parte de la cuenta nº ${n ?? "?"}`;

export type TableActionBody = {
  action?: "round" | "void" | "bill" | "pay" | "move" | "cancel" | "collab" | "label" | "join" | "attach" | "detach" | "inviteRound" | "closeCourtesy";
  label?: string;
  code?: string;
  items?: OrderLineInput[];
  custom?: CustomInput[];
  requestId?: string; // guardado sin conexión: no se duplica al reenviarlo
  lineId?: string;
  round?: number;
  expectedCents?: number;
  reason?: string;
  method?: string;
  cashTenderedCents?: number;
  cashPartCents?: number; // pago mixto: lo que paga en efectivo (el resto, con method)
  units?: { lineId?: unknown; qty?: unknown }[];
  tableId?: string;
};

type Ctx = {
  tenant: { id: string; addons: string[]; settings?: unknown };
  session: SessionPayload;
  order: { id: string; storeId: string | null; tableId: string | null; orderNumber: number | null };
};

export async function runTableAction({ tenant, session, order }: Ctx, b: TableActionBody): Promise<NextResponse> {
  const access = accessOf(session);
  const rid = requestIdOf(b.requestId);
  // Cada puesto, lo suyo: cobrar (caja, encargado, camarero si se le permite) y
  // anular o cerrar sin cobrar (gerente y encargado). Ver lib/roles.ts
  if (!access.mesas) return NextResponse.json({ error: "Tu puesto no tiene acceso a Mesas" }, { status: 403 });
  if (b.action === "pay" && !access.cobrar) return NextResponse.json({ error: "Tu puesto no puede cobrar: avisa a la caja" }, { status: 403 });
  switch (b.action) {
    case "round":
      return once(tenant.id, rid, async () => {
        if (!access.discounts && roundHasDiscount(b)) return NextResponse.json({ error: "No tienes permiso para aplicar descuentos" }, { status: 403 });
        const prepared = await prepareRound(tenant.id, b, access.discounts);
        if ("error" in prepared) return NextResponse.json({ error: prepared.error }, { status: 400 });
        const r = await addRound(tenant.id, order.id, prepared.lines, tenant.addons.includes("COSTS") ? prepared.consumption : [], session.userId, tenant.addons.includes("COSTS") ? prepared.takeaway : []);
        if (roundHasDiscount(b)) await employeeOperation(session, tenant.id, order.storeId, "ORDER_DISCOUNT", order.id);
        await employeeOperation(session, tenant.id, order.storeId, "TABLE_ROUND", order.id);
        after(() => enqueueTablePrint(order.id, { kind: "ROUND", round: r.round }));
        return NextResponse.json(r);
      });
    case "void": {
      if (!access.anular) return NextResponse.json({ error: "Solo el gerente o el encargado pueden anular lo que ya se ha enviado a cocina" }, { status: 403 });
      if (typeof b.lineId !== "string") return NextResponse.json({ error: "Línea no válida" }, { status: 400 });
      const { line, totalCents } = await voidLine(tenant.id, order.id, b.lineId);
      await employeeOperation(session, tenant.id, order.storeId, "TABLE_VOID_LINE", line.id);
      after(() => enqueueTablePrint(order.id, { kind: "VOID", lines: [{ quantity: line.quantity, productName: line.productName, productId: line.productId, modifiers: line.modifiers, note: line.note }] }));
      return NextResponse.json({ totalCents });
    }
    case "inviteRound":
    case "closeCourtesy": {
      if (!canManageTenant(session.role) || !access.discounts) {
        return NextResponse.json({ error: "Solo gerencia puede registrar cortesías" }, { status: 403 });
      }
      if (b.action === "closeCourtesy") {
        await closeCourtesyTable(tenant.id, order.id, session.userId);
        return NextResponse.json({ closed: true });
      }
      const { round, expectedCents } = b;
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      if (typeof round !== "number" || !Number.isSafeInteger(round) || round < 1 ||
          typeof expectedCents !== "number" || !Number.isSafeInteger(expectedCents) || expectedCents <= 0 ||
          !reason || reason.length > 200) {
        return NextResponse.json({ error: "Indica la ronda, su importe y el motivo de la cortesía." }, { status: 400 });
      }
      return NextResponse.json(await inviteTableRound(tenant.id, order.id, session.userId, round, expectedCents, reason));
    }
    case "bill":
      return once(tenant.id, rid, async () => {
        await requestBill(tenant.id, order.id);
        const printed = await enqueueTablePrint(order.id, { kind: "BILL" });
        return NextResponse.json({ printed });
      });
    case "pay": {
      const method = PAY_METHODS.find((m) => m === b.method) as PayMethod | undefined;
      if (!method) return NextResponse.json({ error: "Elige cómo paga" }, { status: 400 });
      const cashPart = method !== "CASH" && Number.isInteger(b.cashPartCents) && (b.cashPartCents as number) > 0 ? (b.cashPartCents as number) : 0;
      const cash = (method === "CASH" || cashPart > 0) && Number.isInteger(b.cashTenderedCents) && (b.cashTenderedCents as number) >= 0 ? (b.cashTenderedCents as number) : null;
      const units = Array.isArray(b.units)
        ? b.units.filter((u): u is { lineId: string; qty: number } => typeof u?.lineId === "string" && Number.isInteger(u?.qty)).slice(0, 200)
        : null;
      return once(tenant.id, rid ? `table-pay:${order.id}:${session.userId}:${rid}` : null, async () => {
        if (!rid) return NextResponse.json({ error: "Falta el identificador del cobro" }, { status: 400 });
        const r = await payTable(tenant.id, order.id, {
          method, cashTenderedCents: cash, units, userId: session.userId, cashPartCents: cashPart,
          storeId: order.storeId, requestId: `table:${order.id}:${session.userId}:${rid}`,
        }).catch((error: unknown) => {
          if (error instanceof CashClosedError) return null;
          throw error;
        });
        if (!r) return NextResponse.json({ error: "Abre la caja principal del local antes de cobrar." }, { status: 409 });
        // VeriFactu: la factura simplificada al cobrar (antes de responder, para enseñar el número).
        const invoice = await issueInvoiceSafe(r.paidOrderId);
        after(() => Promise.all([printTablePayment(r.paidOrderId, access.drawer), notifyCollaboratorSale(r.paidOrderId)]));
        const settings = tenant.settings ?? (await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { settings: true } }))?.settings;
        return NextResponse.json({ ...r, askReceipt: !readPrinting(settings).autoReceipt, invoiceNumber: invoice?.numSerie ?? null, changeCents: cash != null ? cash - (cashPart || r.totalCents) : null });
      });
    }
    case "collab": {
      if (!access.discounts) return NextResponse.json({ error: "No tienes permiso para aplicar descuentos" }, { status: 403 });
      // Vienen de parte de un colaborador (guía, hotel…): su descuento a la cuenta.
      const r = await setTableCollaborator(tenant.id, order.id, typeof b.code === "string" ? b.code.slice(0, 30) : "");
      return NextResponse.json(r);
    }
    case "move": {
      if (typeof b.tableId !== "string") return NextResponse.json({ error: "Elige la mesa" }, { status: 400 });
      const to = b.tableId;
      return once(tenant.id, rid, async () => {
        const moved = await moveTable(tenant.id, order.id, to);
        return NextResponse.json({ tableId: moved.tableId });
      });
    }
    case "label": {
      // Nombre de la mesa durante el servicio («Cumpleaños»): cualquiera que lleve mesas.
      const label = typeof b.label === "string" ? b.label.replace(/\s+/g, " ").trim().slice(0, 30) : "";
      return NextResponse.json(await setTableLabel(tenant.id, order.id, label));
    }
    case "join": {
      if (typeof b.tableId !== "string") return NextResponse.json({ error: "Elige la mesa" }, { status: 400 });
      const to = b.tableId;
      return once(tenant.id, rid, async () => NextResponse.json(await joinTables(tenant.id, order.id, to)));
    }
    case "attach":
    case "detach": {
      // Juntar una mesa libre a esta cuenta, o separarla.
      if (typeof b.tableId !== "string") return NextResponse.json({ error: "Elige la mesa" }, { status: 400 });
      const id = b.tableId;
      return NextResponse.json(await (b.action === "attach" ? attachTable : detachTable)(tenant.id, order.id, id));
    }
    case "cancel": {
      const lines = await prisma.orderLine.count({ where: { orderId: order.id } });
      if (lines && !access.anular) return NextResponse.json({ error: "Una mesa con consumo solo la pueden cerrar sin cobrar el gerente o el encargado" }, { status: 403 });
      const paidParts = await prisma.order.count({ where: { tenantId: tenant.id, tableId: order.tableId, notes: partNote(order.orderNumber), status: "DELIVERED" } });
      if (paidParts) return NextResponse.json({ error: "Parte de esta cuenta ya está cobrada: cobra el resto" }, { status: 400 });
      const current = await prisma.order.findUnique({ where: { id: order.id }, select: { status: true } });
      if (current?.status !== "OPEN") return NextResponse.json({ error: "Esta mesa ya se ha cobrado o cerrado" }, { status: 409 });
      await cancelOrder(order.id, "RESTAURANT", null, { requireUnpaid: true, onCancel: (tx) => employeeOperation(session, tenant.id, order.storeId, "ORDER_CANCEL", order.id, tx) });
      return NextResponse.json({ ok: true });
    }
    default:
      return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  }
}
