import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const { createOrder, findStore, findOrder } = vi.hoisted(() => ({
  createOrder: vi.fn(),
  findStore: vi.fn(),
  findOrder: vi.fn(),
}));

vi.mock("@/app/lib/createOrder", () => ({ createOrderWithNumber: createOrder }));
vi.mock("@/app/lib/prisma", () => ({
  prisma: {
    store: { findUnique: findStore },
    order: { findUnique: findOrder },
  },
}));

const token = "test-token-with-more-than-32-characters";
const order = {
  externalId: "JET-1",
  channel: "DELIVERY",
  paid: true,
  items: [{ name: "Bocadillo", quantity: 1, unitPriceCents: 850, totalCents: 900, modifiers: ["Queso"] }],
  totalCents: 900,
};
const saved = { id: "local-order", orderNumber: 54 };

function send(body: unknown = order, authorization = token, storeId = "arabial", source = "JUST_EAT") {
  return POST(new Request("http://localhost", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { authorization: `Bearer ${authorization}` },
  }), { params: Promise.resolve({ storeId, source }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MARKETPLACE_ORDER_CREDENTIALS", JSON.stringify({ arabial: { JUST_EAT: { token } } }));
  findStore.mockResolvedValue({ active: true, tenantId: "estafeten", estimatedDeliveryMinutes: 45 });
  findOrder.mockResolvedValue(null);
  createOrder.mockResolvedValue(saved);
});

afterEach(() => vi.unstubAllEnvs());

describe("marketplace orders", () => {
  it("creates an order in the existing flow with its external identity and kitchen details", async () => {
    const response = await send();
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ...saved, duplicate: false });
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "estafeten",
      storeId: "arabial",
      source: "JUST_EAT",
      marketplaceOrderId: "JET-1",
      payment: { method: "CARD", provider: "MARKETPLACE", paid: true },
      kitchenAt: null,
      lines: [expect.objectContaining({ productName: "Bocadillo", totalCents: 900, modifiers: [{ groupCode: "EXTRA", option: "Queso" }] })],
    }));
  });

  it("scopes the credential to a store and marketplace", async () => {
    expect((await send(order, token, "other-store")).status).toBe(401);
    expect((await send(order, token, "arabial", "GLOVO")).status).toBe(401);
    expect(findStore).not.toHaveBeenCalled();
  });

  it("rejects inconsistent totals before writing an order", async () => {
    expect((await send({ ...order, totalCents: 1 })).status).toBe(400);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("returns the existing order on repeated delivery", async () => {
    findOrder.mockResolvedValue(saved);
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...saved, duplicate: true });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("returns the winner if two deliveries race on the unique index", async () => {
    findOrder.mockResolvedValueOnce(null).mockResolvedValueOnce(saved);
    createOrder.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Duplicate key", {
      code: "P2002",
      clientVersion: Prisma.prismaVersion.client,
    }));
    expect(await (await send()).json()).toEqual({ ...saved, duplicate: true });
    expect(createOrder).toHaveBeenCalledTimes(1);
  });
});
