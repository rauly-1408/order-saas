import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/lib/prisma", () => ({
  prisma: {
    order: { findUnique: vi.fn() },
    printJob: { createManyAndReturn: vi.fn() },
    brandAsset: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

import { prisma } from "@/app/lib/prisma";
import { enqueueOrderPrintJobs, previewOrderPrint } from "@/app/lib/printing";

const load = vi.mocked(prisma.order.findUnique);
function order(slug: string, printing = { skipPreview: true }) {
  load.mockResolvedValue({
    id: "order-id",
    tenantId: "tenant-id",
    storeId: "store-id",
    tenant: { name: "Restaurante de prueba", slug, settings: { printing } },
    store: { address: null, phone: null },
    table: null,
    invoices: [],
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

  it("conserva el comportamiento de comandas y de los demás restaurantes", async () => {
    order("demo");
    expect((await previewOrderPrint("order-id", "KITCHEN"))?.items).toEqual([]);
    order("otro-restaurante");
    expect((await previewOrderPrint("order-id", "RECEIPT"))?.items).toEqual([]);
  });
});
