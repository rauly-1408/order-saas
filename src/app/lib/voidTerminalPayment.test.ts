import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { canVoidTerminalPayment, voidTerminalPaymentInTransaction } from "./voidTerminalPayment";

const input = { orderId: "test-ticket", storeId: "local", sessionId: "caja", reason: "Pedido de prueba sin cobro" };
const scope = { tenantId: "restaurante", userId: "encargado", storeId: "local" };
const paidAt = new Date("2026-01-01T22:46:00Z");
const base = {
  id: input.orderId, storeId: input.storeId, cashSessionId: input.sessionId, paidAt,
  source: "TABLE", status: "DELIVERED", paymentStatus: "PAID", paymentMethod: "CARD_TERMINAL",
  totalCents: 1315, cashPartCents: 0, tableId: "mesa-2", orderNumber: 900,
};
function fixture() {
  const order = { ...base };
  const events: unknown[] = [];
  const tx = {
    order: {
      findFirst: vi.fn(async (query: { where: { id?: string } }) => query.where.id ? order : null),
      updateMany: vi.fn(async ({ data }) => { Object.assign(order, data); return { count: 1 }; }),
    },
    cashSession: { findFirst: vi.fn(async () => ({
      openedAt: new Date("2026-01-01T10:00:00Z"), shifts: [] as { endedAt: Date }[],
    })) },
    tenant: { findUnique: vi.fn(async () => ({ settings: {} })) },
    invoice: { findFirst: vi.fn<() => Promise<{ id: string } | null>>(async () => null) },
    cashRefund: { findFirst: vi.fn<() => Promise<{ id: string } | null>>(async () => null) },
    employeeOperation: {
      findFirst: vi.fn(async () => events.length ? { id: "audit" } : null),
      create: vi.fn(async ({ data }) => { events.push(data); return data; }),
    },
  };
  const lock = vi.fn(async () => {});
  const run = (overrides = {}, fiscal = false) => voidTerminalPaymentInTransaction(
    tx as unknown as Prisma.TransactionClient, { ...scope, ...overrides }, input, () => fiscal, lock,
  );
  return { order, events, tx, lock, run };
}

describe("anular un cobro de datáfono registrado por error", () => {
  it("solo permite al gerente y al encargado con los permisos correspondientes", () => {
    expect(canVoidTerminalPayment({ role: "TENANT_ADMIN" })).toBe(true);
    expect(canVoidTerminalPayment({ role: "STAFF", position: "ENCARGADO" })).toBe(true);
    expect(canVoidTerminalPayment({ role: "STAFF", position: "ENCARGADO", employeePermissions: { refunds: false } })).toBe(false);
    expect(canVoidTerminalPayment({ role: "STAFF", position: "CAJA", employeePermissions: { anular: true, refunds: true } })).toBe(false);
    expect(canVoidTerminalPayment({ role: "STAFF", position: "CAMARERO" })).toBe(false);
  });

  it("conserva el importe en el ticket anulado, no toca caja ni pasarelas y registra el motivo una sola vez", async () => {
    const f = fixture();
    expect(await f.run()).toEqual({ ok: true });
    expect(f.order).toMatchObject({ status: "CANCELLED", paymentStatus: "UNPAID", paidAt: null, totalCents: 1315 });
    expect(f.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: input.orderId, tenantId: scope.tenantId, storeId: scope.storeId, paymentStatus: "PAID" }),
    }));
    expect(f.events).toEqual([expect.objectContaining({ employeeId: scope.userId, targetId: input.orderId,
      action: "ORDER_VOID_TERMINAL_PAYMENT", details: expect.objectContaining({ reason: input.reason, recordedCents: 1315 }) })]);
    expect(await f.run()).toEqual({ ok: true });
    expect(f.tx.order.updateMany).toHaveBeenCalledTimes(1);
    expect(f.tx.employeeOperation.create).toHaveBeenCalledTimes(1);
  });

  it("rechaza otro local antes de intentar modificarlo", async () => {
    const f = fixture();
    expect(await f.run({ storeId: "otro" })).toMatchObject({ status: 403 });
    expect(f.lock).not.toHaveBeenCalled();
  });

  it.each([
    { paymentProvider: "STRIPE" }, { cashPartCents: 500 }, { tipCents: 100 },
    { cashSessionId: "otra" }, { notes: "Parte de la cuenta nº 8" }, { paymentRef: "existente" },
    { status: "CANCELLED" },
  ])("rechaza casos incompatibles: %o", async (changes) => {
    const f = fixture();
    Object.assign(f.order, changes);
    expect(await f.run()).toMatchObject({ status: 409 });
    expect(f.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("no reescribe ventas de un turno ya cerrado", async () => {
    const f = fixture();
    f.tx.cashSession.findFirst.mockResolvedValueOnce({ openedAt: new Date("2026-01-01T10:00Z"),
      shifts: [{ endedAt: new Date("2026-01-01T22:50Z") }] });
    expect(await f.run()).toMatchObject({ status: 409 });
    expect(f.events).toHaveLength(0);
  });

  it("no modifica un ticket facturado, con VeriFactu activo, dividido o con devolución", async () => {
    const f = fixture();
    expect(await f.run({}, true)).toMatchObject({ status: 409 });
    f.tx.invoice.findFirst.mockResolvedValueOnce({ id: "factura" });
    expect(await f.run()).toMatchObject({ status: 409 });
    f.tx.cashRefund.findFirst.mockResolvedValueOnce({ id: "devolucion" });
    expect(await f.run()).toMatchObject({ status: 409 });
    f.tx.order.findFirst.mockResolvedValueOnce(f.order).mockResolvedValueOnce({ ...f.order, id: "parte" });
    expect(await f.run()).toMatchObject({ status: 409 });
    expect(f.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("no deja auditoría si el cobro cambió antes de escribir", async () => {
    const f = fixture();
    f.tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await f.run()).toMatchObject({ status: 409 });
    expect(f.events).toHaveLength(0);
  });
});
