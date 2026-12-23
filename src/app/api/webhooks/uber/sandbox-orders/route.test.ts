import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const { findFirst, findUnique, findOrder, createOrder, executeRaw } = vi.hoisted(() => ({
  findFirst: vi.fn(), findUnique: vi.fn(), findOrder: vi.fn(), createOrder: vi.fn(), executeRaw: vi.fn(),
}));
vi.mock("@/app/lib/prisma", () => ({
  prisma: {
    $executeRaw: executeRaw,
    store: { findFirst, findUnique },
    order: { findUnique: findOrder },
  },
}));
vi.mock("@/app/lib/createOrder", () => ({ createOrderWithNumber: createOrder }));

const id = "11111111-2222-4333-8444-555555555555";
const uberStore = "e4aacad4-c83c-4a09-9458-dd0b41527a5b";
const store = "norapp-uber-sandbox-store";
const key = "test-fixture-signing-key-not-a-real-secret";
const creds = { [store]: { UBER_EATS: { token: "fixture-token-this-is-not-a-real-token", printKitchen: false } } };
const event = { event_type: "orders.notification", event_id: "fixture-fa228", resource_href: "https://api.uber.com/do-not-follow", meta: { user_id: uberStore, resource_id: id } };
const eur = (amount: number) => ({ amount, currency_code: "EUR" });
function details() {
  return { id, store: { id: uberStore }, brand: "UBER_EATS", current_state: "CREATED", type: "DELIVERY_BY_UBER",
    cart: { items: [{ title: "Best Burger", quantity: 1, price: { unit_price: eur(100), total_price: eur(100) } }] },
    payment: { charges: { total: eur(518), cash_amount_due: eur(0) } } };
}
function request(input: Record<string, unknown> = event, signature?: string, environment = "sandbox") {
  const body = JSON.stringify(input);
  return new Request("https://preview.norapp.test/api/webhooks/uber/sandbox", {
    method: "POST", body,
    headers: { "x-environment": environment, "x-uber-signature": signature ?? createHmac("sha256", key).update(body).digest("hex") },
  });
}
let saved: { id: string; orderNumber: number } | null;
const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  Object.entries({
    VERCEL_ENV: "preview", UBER_SANDBOX_INGEST_ENABLED: "1", UBER_SANDBOX_SIGNING_KEY: key,
    UBER_SANDBOX_CLIENT_ID: "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94", UBER_SANDBOX_CLIENT_SECRET: "fixture-api-secret",
    UBER_SANDBOX_UBER_STORE_ID: uberStore, UBER_SANDBOX_NORAPP_STORE_ID: store,
    UBER_SANDBOX_EXPECTED_DB_HOST: "staging-db.test", DATABASE_URL: "postgresql://test@staging-db.test/sandbox",
    MARKETPLACE_ORDER_CREDENTIALS: JSON.stringify(creds),
  }).forEach(([name, value]) => vi.stubEnv(name, value));
  saved = null;
  findFirst.mockResolvedValue({ id: store });
  findUnique.mockResolvedValue({ active: true, tenantId: "test-tenant", estimatedDeliveryMinutes: 20 });
  findOrder.mockImplementation(async () => saved);
  createOrder.mockImplementation(async () => saved = { id: "local-fixture", orderNumber: 1 });
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "https://sandbox-login.uber.com/oauth/v2/token") return Response.json({ access_token: "fixture-access-token" });
    if (url === `https://test-api.uber.com/v2/eats/order/${id}`) return Response.json(details());
    throw new Error("unexpected network call");
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Uber sandbox → Norapp's marketplace route", () => {
  it("uses only Uber sandbox hosts and sends one order through the real marketplace route", async () => {
    expect((await POST(request())).status).toBe(200);
    expect((await POST(request())).status).toBe(200);
    expect(findFirst).toHaveBeenCalledWith({ where: { id: store, active: true, tenant: { slug: "norapp-sandbox" } }, select: { id: true } });
    expect(findOrder).toHaveBeenCalledWith(expect.objectContaining({ where: { storeId_source_marketplaceOrderId: {
      storeId: store, source: "UBER_EATS", marketplaceOrderId: id,
    } } }));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://sandbox-login.uber.com/oauth/v2/token", `https://test-api.uber.com/v2/eats/order/${id}`,
      "https://sandbox-login.uber.com/oauth/v2/token", `https://test-api.uber.com/v2/eats/order/${id}`,
    ]);
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "test-tenant", source: "UBER_EATS", totalCents: 518, kitchenAt: null, retention: false,
      lines: [expect.objectContaining({ productName: "Best Burger", quantity: 1 })],
    }));
  });
  it("fails closed in production, on the wrong database, and when printing is enabled", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await POST(request())).status).toBe(404);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("UBER_SANDBOX_EXPECTED_DB_HOST", "wrong-db.test");
    expect((await POST(request())).status).toBe(404);
    vi.stubEnv("UBER_SANDBOX_EXPECTED_DB_HOST", "staging-db.test");
    vi.stubEnv("MARKETPLACE_ORDER_CREDENTIALS", JSON.stringify({ [store]: { UBER_EATS: { ...creds[store].UBER_EATS, printKitchen: true } } }));
    expect((await POST(request())).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });
  it("rejects a bad signature and another Uber store", async () => {
    expect((await POST(request(event, "0".repeat(64)))).status).toBe(401);
    expect((await POST(request({ ...event, meta: { ...event.meta, user_id: "different-store" } }))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("won't import to a non-sandbox tenant, or import details with a different store", async () => {
    findFirst.mockResolvedValueOnce(null);
    expect((await POST(request())).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: "fixture-access-token" }))
      .mockResolvedValueOnce(Response.json({ ...details(), store: { id: "different-store" } }));
    expect((await POST(request())).status).toBe(422);
    expect(createOrder).not.toHaveBeenCalled();
  });
  it("does not convert a canceled order or claim success if sandbox OAuth fails", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: "fixture-access-token" }))
      .mockResolvedValueOnce(Response.json({ ...details(), current_state: "CANCELED" }));
    expect((await POST(request())).status).toBe(200);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await POST(request())).status).toBe(502);
    expect(createOrder).not.toHaveBeenCalled();
  });
});

it("rejects OAuth credentials as signing keys and rejects ambiguous signatures", async () => {
  const digest = createHmac("sha256", "fixture-api-secret").update(JSON.stringify(event)).digest("hex");
  expect((await POST(request(event, digest + "," + digest))).status).toBe(401);
  expect((await POST(request(event, digest, "production"))).status).toBe(401);
  expect((await POST(request(event, digest))).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
  const valid = createHmac("sha256", key).update(JSON.stringify(event)).digest("hex");
  expect((await POST(request(event, "sha256=" + valid.toUpperCase(), "SANDBOX"))).status).toBe(200);
  expect(createOrder).toHaveBeenCalledTimes(1);
});

it("ignores the unsigned environment label and checks order identity in sandbox", async () => {
  expect((await POST(request(event, undefined, "production"))).status).toBe(200);
  expect(createOrder).toHaveBeenCalledTimes(1);
  vi.stubEnv("UBER_SANDBOX_CLIENT_ID", "different-app");
  expect((await POST(request())).status).toBe(404);
});

it.each(["store.provisioned", "store.deprovisioned", "store.menu_refresh_request", "store.status.changed"])(
  "records signed %s once and acknowledges duplicate delivery", async (event_type) => {
    const notice = { ...event, event_type, meta: { user_id: uberStore, resource_id: uberStore } };
    executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(0).mockRejectedValueOnce(new Error("unavailable"));
    expect((await POST(request(notice, "0".repeat(64)))).status).toBe(401);
    expect((await POST(request(notice, undefined, "production"))).status).toBe(200);
    expect((await POST(request(notice))).status).toBe(200);
    expect((await POST(request(notice))).status).toBe(503);
    expect(executeRaw).toHaveBeenCalledTimes(3);
    expect(executeRaw.mock.calls[0].slice(1)).toEqual([notice.event_id, event_type, uberStore]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  },
);

it.each(["store.provisioned", "store.deprovisioned"])(
  "accepts the documented signed store lifecycle envelope for %s", async (event_type) => {
    const notice = {event_type, store_id: uberStore, resource_href: "https://api.uber.com/do-not-follow",
      webhook_meta: { client_id: "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94", webhook_msg_timestamp: 1624978285,
        webhook_msg_uuid: "f6f528ae-5ee7-4811-a65b-bb1b11c31db6" }};
    executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    expect((await POST(request(notice))).status).toBe(200);
    expect((await POST(request(notice))).status).toBe(200);
    expect(executeRaw.mock.calls[0].slice(1)).toEqual([notice.webhook_meta.webhook_msg_uuid, event_type, uberStore]);
    expect((await POST(request({...notice, store_id: "another-store"}))).status).toBe(403);
    expect((await POST(request({...notice, webhook_meta: {...notice.webhook_meta, client_id: "other-app"}}))).status).toBe(403);
    expect((await POST(request(notice, "0".repeat(64)))).status).toBe(401);
    expect((await POST(request({...notice,event_id: "conflicting-id"}))).status).toBe(400);
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  }
);
