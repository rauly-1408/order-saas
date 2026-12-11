import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const secret = "local-test-secret";
const body = JSON.stringify({ event_type: "orders.notification", event_id: "event-1", meta: { user_id: "sandbox-store" } });
function signedRequest(payload = body, environment = "sandbox", key = secret) {
  return new Request("https://example.test/api/webhooks/uber/sandbox", {
    method: "POST",
    body: payload,
    headers: {
      "x-environment": environment,
      "x-uber-signature": createHmac("sha256", key).update(payload).digest("hex"),
    },
  });
}

describe("Uber Eats sandbox connectivity", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("UBER_EATS_SANDBOX_CLIENT_SECRET", secret);
    vi.stubEnv("UBER_EATS_SANDBOX_STORE_ID", "sandbox-store");
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("acknowledges a signed test notification with an empty body", async () => {
    const response = await POST(signedRequest());
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });
  it("rejects a signature from a different key", async () => {
    expect((await POST(signedRequest(body, "sandbox", "wrong"))).status).toBe(401);
  });
  it("rejects a production request even with a valid signature", async () => {
    expect((await POST(signedRequest(body, "production"))).status).toBe(401);
  });
  it("rejects events from a different store", async () => {
    expect((await POST(signedRequest(body.replace("sandbox-store", "other-store")))).status).toBe(403);
  });
  it("never enables the route in a production deployment", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await POST(signedRequest())).status).toBe(404);
  });
  it("remains disabled without an allowlisted store", async () => {
    vi.stubEnv("UBER_EATS_SANDBOX_STORE_ID", "");
    expect((await POST(signedRequest())).status).toBe(404);
  });
  it("rejects an oversized body", async () => {
    expect((await POST(signedRequest("a".repeat(65_537)))).status).toBe(413);
  });
  it("rejects malformed JSON and other event types", async () => {
    expect((await POST(signedRequest("{"))).status).toBe(400);
    expect((await POST(signedRequest(body.replace("orders.notification", "orders.cancel")))).status).toBe(422);
  });
});
