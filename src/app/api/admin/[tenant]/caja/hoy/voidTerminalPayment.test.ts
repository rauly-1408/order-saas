import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const tenant = { id: "sandbox-tenant", settings: { timeZone: "Europe/Madrid" } };
  const time = new Date("2026-12-14T21:46:00Z");
  const shared = { tenantId: tenant.id, storeId: "sandbox", channel: "TAKEAWAY", source: "TABLE", status: "DELIVERED",
    paymentMethod: "CARD_TERMINAL", paymentStatus: "PAID", cashPartCents: 0, tableId: "mesa-2", cashSessionId: "caja",
    paidAt: time, createdAt: time, customerName: "Mesa 2", customerPhone: "", dineIn: true };
  return {
    tenant, payment: { ...shared, id: "prueba", orderNumber: 900, totalCents: 1315 },
    regular: { ...shared, id: "normal", orderNumber: 901, totalCents: 1145 },
    actor: { role: "STORE_MANAGER", position: "ENCARGADO", seesTakings: true, tenantId: tenant.id, storeId: "sandbox", userId: "u" },
    audits: [] as { details: { reason: string } }[],
  };
});

vi.mock("@/app/lib/auth", () => ({ getSessionFromRequest: async () => h.actor, denyUnlessArea: () => null }));
vi.mock("@/app/lib/cashRegister", () => ({ lockCashStore: vi.fn() }));
vi.mock("@/app/lib/verifactu", () => ({ readVerifactu: () => ({ enabled: false }) }));
vi.mock("@/app/lib/prisma", () => {
  const db = {
    tenant: { findUnique: async () => h.tenant },
    store: { findFirst: async () => ({ id: h.payment.storeId }) },
    order: {
      findFirst: async ({ where }: { where: { id?: string } }) => where.id ? { ...h.payment } : null,
      findMany: async () => [h.payment, h.regular],
      updateMany: async ({ data }: { data: Partial<typeof h.payment> }) => { Object.assign(h.payment, data); return { count: 1 }; },
    },
    orderLine: { findMany: async () => [] },
    invoice: { findFirst: async () => null },
    cashSession: { findFirst: async () => ({ openedAt: new Date("2026-12-14T12:00Z"), shifts: [] }) },
    cashRefund: {
      findFirst: async () => null, groupBy: async () => [],
      aggregate: async () => ({ _sum: { cashCents: null, otherCents: null } }),
    },
    employeeOperation: {
      findFirst: async () => h.audits[0] ?? null,
      create: async ({ data }: { data: typeof h.audits[number] }) => { h.audits.push(data); return data; },
    },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(db),
  };
  return { prisma: db };
});

import { GET as getCaja } from "./route";
import { GET as getTicket, POST } from "../ticket/[orderId]/route";

const root = "http://localhost/api/admin/sandbox/caja";
const target = { params: Promise.resolve({ tenant: "sandbox", orderId: h.payment.id }) };
const report = () => getCaja(new NextRequest(`${root}/hoy?fecha=2026-12-14`)).then((r) => r.json());
const readTicket = () => getTicket(new NextRequest(`${root}/ticket/prueba`), target).then((r) => { if (!r) throw new Error("Ticket sin respuesta"); return r.json(); });
async function submit(confirmedNoCharge = true) {
  const response = await POST(new NextRequest(`${root}/ticket/prueba`, { method: "POST",
    body: JSON.stringify({ sessionId: "caja", reason: "Prueba sin cobro real", confirmedNoCharge }) }), target);
  if (!response) throw new Error("Anulación sin respuesta");
  return response;
}

beforeEach(() => {
  vi.stubEnv("NORAPP_VOID_TERMINAL_PAYMENT_TENANT", "sandbox");
  Object.assign(h.payment, { status: "DELIVERED", paidAt: h.payment.createdAt, paymentStatus: "PAID" });
  h.audits.length = 0;
  h.actor.position = "ENCARGADO";
});
afterEach(() => vi.unstubAllEnvs());

describe("flujo de Caja con datos simulados", () => {
  it("resta exactamente 13,15 € sin afectar el otro ticket, devolver dinero ni perder historial", async () => {
    expect(await report()).toMatchObject({ sales: 2, totalCents: 2460, byPayment: { CARD_TERMINAL: 2460 }, refundedCents: 0 });
    expect(await readTicket()).toMatchObject({ voidCashSessionId: "caja" });
    expect((await submit()).status).toBe(200);
    expect(await report()).toMatchObject({ sales: 1, totalCents: 1145, byPayment: { CARD_TERMINAL: 1145 }, cancelled: 1, pendingCents: 0, refundedCents: 0,
      orders: [{ id: "prueba", status: "CANCELLED", totalCents: 1315, paid: false }, { id: "normal", status: "DELIVERED", paid: true }] });
    expect(await readTicket()).toMatchObject({ voidReason: "Prueba sin cobro real", voidCashSessionId: null });
    expect((await submit()).status).toBe(200);
    expect(h.audits).toHaveLength(1);
  });

  it("requiere confirmación explícita, rol válido y habilitación en el entorno", async () => {
    expect((await submit(false)).status).toBe(400);
    h.actor.position = "CAJA";
    expect((await submit()).status).toBe(403);
    h.actor.position = "ENCARGADO";
    vi.stubEnv("NORAPP_VOID_TERMINAL_PAYMENT_TENANT", "otro-restaurante");
    expect((await submit()).status).toBe(404);
    expect(h.audits).toHaveLength(0);
  });
});
