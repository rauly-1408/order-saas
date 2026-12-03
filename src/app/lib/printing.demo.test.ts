import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/lib/prisma", () => ({
  prisma: {
    order: { findUnique: vi.fn() },
    printJob: { createManyAndReturn: vi.fn() },
    cashShift: { findUnique: vi.fn() },
    cashSession: { findUnique: vi.fn() },
    tenant: { findUnique: vi.fn() },
    store: { findUnique: vi.fn().mockResolvedValue({ name: "Local demo" }) },
    brandAsset: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

import { prisma } from "@/app/lib/prisma";
import { enqueueCashReport, enqueueOrderPrintJobs, previewCashReport, previewOrderPrint } from "@/app/lib/printing";

const load = vi.mocked(prisma.order.findUnique);
function order(slug: string, printing = { skipPreview: true }, invoices: unknown[] = []) {
  load.mockResolvedValue({
    id: "order-id",
    tenantId: "tenant-id",
    storeId: "store-id",
    tenant: { name: "Restaurante de prueba", slug, settings: { printing } },
    store: { address: null, phone: null },
    table: null,
    invoices,
    createdAt: new Date("2026-12-02T18:00:00Z"),
    orderNumber: 6,
    source: "ONLINE",
    channel: "PICKUP",
    paymentMethod: "CASH",
    paymentStatus: "PAID",
    totalCents: 1300,
    items: [{ productName: "Patatas bravas", quantity: 1, totalCents: 1300, modifiers: [] }],
  } as unknown as NonNullable<Awaited<ReturnType<typeof load>>>);
}

describe("Vista previa del ticket de la demo", () => {
  it("muestra el ticket real sin impresora y no encola impresiones", async () => {
    order("demo");
    const result = await previewOrderPrint("order-id", "RECEIPT");
    expect(result?.skipPreview).toBe(false);
    expect(result?.items).toHaveLength(1);
    expect(result?.items[0]).toMatchObject({ printer: null, width: 48, copies: 1 });
    expect(result?.items[0].preview.lines.length).toBeGreaterThan(0);
    expect(await enqueueOrderPrintJobs("order-id", ["RECEIPT"], { reprint: true })).toEqual([]);
    expect(prisma.printJob.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("muestra la comanda de la demo sin impresora y conserva el flujo de los demás restaurantes", async () => {
    order("demo");
    const result = await previewOrderPrint("order-id", "KITCHEN");
    expect(result?.skipPreview).toBe(false);
    expect(result?.items[0]).toMatchObject({ printer: null, width: 48 });
    expect(result?.items[0].preview.lines).toEqual(expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("Patatas bravas") })]));
    expect(await enqueueOrderPrintJobs("order-id", ["KITCHEN"], { reprint: true })).toEqual([]);
    order("otro-restaurante");
    expect((await previewOrderPrint("order-id", "RECEIPT"))?.items).toEqual([]);
  });
});

it("consulta el ticket emitido indicado sin impresora ni impresión automática", async () => {
  order("estafeten", { skipPreview: true }, [{
    id: "ticket-id",
    invoiceType: "F2",
    numSerie: "T2026-000006",
    issueDate: "02-12-2026",
    taxRate: 10,
    taxCents: 118,
    baseCents: 1182,
    totalCents: 1300,
    environment: "PRUEBAS",
  }]);

  const result = await previewOrderPrint("order-id", "RECEIPT", { issuedTicketId: "ticket-id" });
  expect(result?.skipPreview).toBe(false);
  expect(result?.items[0]).toMatchObject({ printer: null, width: 48 });
  expect(result?.items[0].preview.lines.length).toBeGreaterThan(0);
  expect(await previewOrderPrint("order-id", "RECEIPT", { issuedTicketId: "otro-ticket" })).toBeNull();
  expect(prisma.printJob.createManyAndReturn).not.toHaveBeenCalled();
});

it("permite consultar el ticket comercial de una venta cobrada sin registro F2", async () => {
  order("otro-restaurante");
  const result = await previewOrderPrint("order-id", "RECEIPT", { saleTicket: true });
  expect(result?.skipPreview).toBe(false);
  expect(result?.items[0]).toMatchObject({ printer: null, width: 48 });
  expect(result?.items[0].preview.lines.length).toBeGreaterThan(0);
  expect(prisma.printJob.createManyAndReturn).not.toHaveBeenCalled();
});

describe("Vista previa de cierres de la demo", () => {
  const startedAt = new Date("2026-12-02T18:00:00Z");
  const endedAt = new Date("2026-12-02T20:00:00Z");
  const summary = { orders: 1, totalCents: 1300, byPayment: { CASH: 1300 }, inCents: 0, outCents: 0 };
  const amounts = { expectedCashCents: 1300, countedCashCents: 1300, differenceCents: 0, summary };

  it("muestra el turno y el cierre del día sin generar trabajos de impresión", async () => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ name: "Demo NorApp", slug: "demo", settings: { printing: { skipPreview: true } } } as never);
    const shift = { ...amounts, number: 1, startedAt, endedAt, openingCashCents: 0, session: { tenantId: "tenant-id", storeId: "store-id" } };
    vi.mocked(prisma.cashShift.findUnique).mockResolvedValue(shift as never);
    vi.mocked(prisma.cashSession.findUnique).mockResolvedValue({
      ...amounts, openedAt: startedAt, closedAt: endedAt, openingFloatCents: 0, tenantId: "tenant-id", storeId: "store-id", shifts: [shift],
    } as never);

    for (const [report, text] of [
      [{ shiftId: "shift-id" }, "TURNO X1"],
      [{ sessionId: "session-id", detailed: true }, "Informe Z detallado"],
    ] as const) {
      const result = await previewCashReport(report);
      expect(result?.skipPreview).toBe(false);
      expect(result?.items[0]).toMatchObject({ printer: null, width: 48 });
      expect(result?.items[0].preview.lines).toEqual(expect.arrayContaining([expect.objectContaining({ text })]));
      expect(await enqueueCashReport(report)).toEqual([]);
    }
    expect(prisma.printJob.createManyAndReturn).not.toHaveBeenCalled();
  });
});
