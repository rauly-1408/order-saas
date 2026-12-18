import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenant: vi.fn(),
  currentSession: vi.fn(),
  raw: vi.fn(),
  audit: vi.fn(),
  order: vi.fn(),
  issue: vi.fn(),
  recipient: vi.fn(),
  emailConfigured: vi.fn(),
  loadDoc: vi.fn(),
}));

vi.mock("@/app/lib/prisma", () => ({ prisma: { tenant: { findUnique: mocks.tenant }, order: { findFirst: mocks.order }, $queryRaw: mocks.raw } }));
vi.mock("@/app/lib/auth", () => ({ getSessionFromRequest: mocks.currentSession, denyUnlessArea: () => null }));
vi.mock("@/app/lib/employeeAudit", () => ({ employeeOperation: mocks.audit }));
vi.mock("@/app/lib/email", () => ({ emailConfigured: mocks.emailConfigured, sendEmail: vi.fn() }));
vi.mock("@/app/lib/invoiceDoc", () => ({ invoiceEmail: vi.fn(), loadInvoiceDoc: mocks.loadDoc }));
vi.mock("@/app/lib/verifactu", () => ({ readVerifactu: () => ({ enabled: false }), VerifactuError: Error, issueFullInvoice: mocks.issue, readRecipient: mocks.recipient }));

import { GET, POST } from "./route";

const request = (params = "") => new NextRequest(`https://nora.test/api/admin/montecristo/facturas?type=all${params}`);
const saleTicket = {
  total: 34, id: "sale-44", orderId: "sale-44", invoiceType: "F2", saleTicket: true, numSerie: "#44",
  issueDate: null, sortedAt: new Date("2026-12-16T23:10:00.000Z"), totalCents: 1100, aeatStatus: null,
  recipientName: null, recipientNif: null, orderNumber: 44,
};

describe("Facturas y tickets: Todos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.emailConfigured.mockReturnValue(false);
    mocks.tenant.mockResolvedValue({ id: "montecristo", settings: { timezone: "Europe/Madrid" } });
    mocks.currentSession.mockResolvedValue({ role: "EMPLOYEE", tenantId: "montecristo", storeId: "local-1" });
  });

  it("devuelve el ticket de venta junto con la factura y conserva sus destinos", async () => {
    mocks.raw.mockResolvedValue([
      saleTicket,
      { ...saleTicket, id: "invoice-45", orderId: "sale-45", invoiceType: "F3",
        saleTicket: false, issueDate: "17-12-2026", numSerie: "F2026-000001", orderNumber: 45 },
    ]);

    const response = await GET(request("&page=1&pageSize=10&search=%2344"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      total: 34, hasMore: true, recent: [
        { id: "sale-44", orderId: "sale-44", invoiceType: "F2", saleTicket: true, numSerie: "#44",
          issueDate: "17/12/2026", order: { orderNumber: 44 } },
        { id: "invoice-45", saleTicket: false, invoiceType: "F3", issueDate: "17-12-2026" },
      ],
    });
    const sql = mocks.raw.mock.calls[0][0];
    expect(sql.text).toContain("UNION ALL");
    expect(sql.text).toContain("NOT EXISTS");
    expect(sql.text).not.toContain("#44");
    expect(sql.values).toContain(44);
    expect(sql.values.filter((value: unknown) => value === "local-1")).toHaveLength(3);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), "montecristo", "local-1", "INVOICE_LIST");
  });

  it("devuelve el total aunque la página esté fuera de rango", async () => {
    mocks.raw.mockResolvedValue([{ id: null, total: 34 }]);
    const response = await GET(request("&page=6&pageSize=10"));
    expect(await response.json()).toMatchObject({ total: 34, recent: [], hasMore: false });
    expect(mocks.raw.mock.calls[0][0].values.slice(-2)).toEqual([10, 50]);
  });

  it("devuelve la factura emitida aunque falle la carga del documento para el correo", async () => {
    mocks.order.mockResolvedValue({ id: "sale-44", storeId: "local-1" });
    mocks.recipient.mockReturnValue({ nif: "12345678Z", name: "Cliente", address: "Dirección" });
    mocks.issue.mockResolvedValue({ id: "invoice-44", numSerie: "F2026-000001" });
    mocks.emailConfigured.mockReturnValue(true);
    mocks.loadDoc.mockRejectedValue(new Error("No disponible"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await POST(new NextRequest(request().url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: "sale-44", email: "cliente@example.com" }),
      }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ id: "invoice-44", numSerie: "F2026-000001", sent: false });
      expect(mocks.issue).toHaveBeenCalledTimes(1);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("no consulta documentos de otro restaurante", async () => {
    mocks.currentSession.mockResolvedValue({ role: "EMPLOYEE", tenantId: "otro", storeId: "otro-local" });
    expect((await GET(request())).status).toBe(403);
    expect(mocks.raw).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
