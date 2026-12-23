import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparePosRelink, validate } from "./validate-uber-sandbox.mjs";

const storeId = "e4aacad4-c83c-4a09-9458-dd0b41527a5b";
const localStore = "norapp-uber-sandbox-store";

function fixture() {
  const calls = [];
  const evidence = [];
  const state = { event: { processedAt: null, responseStatus: null }, status: 204 };
  const db = {
    tenant: { findMany: async () => [{ id: "fixture", slug: "norapp-sandbox" }] },
    store: { findFirst: async () => ({ id: localStore }) },
    $disconnect: async () => {},
    $transaction: async (run) => run({
      $queryRaw: async () => state.event ? [state.event] : [],
      $executeRaw: async (_, status) => {
        state.event = { processedAt: new Date(), responseStatus: status };
      },
    }),
  };
  return {
    calls, state, evidence, options: {
      env: {
        UBER_SANDBOX_VALIDATION_BRANCH: "uber-sandbox-norapp-orders",
        UBER_SANDBOX_CLIENT_ID: "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94",
        UBER_SANDBOX_UBER_STORE_ID: storeId,
        UBER_SANDBOX_NORAPP_STORE_ID: localStore,
        UBER_SANDBOX_CLIENT_SECRET: "fixture-secret",
        UBER_SANDBOX_EXPECTED_DB_HOST: "staging-db.test",
        DATABASE_URL: "postgresql://test@staging-db.test/sandbox",
        MARKETPLACE_ORDER_CREDENTIALS: JSON.stringify({ [localStore]: { UBER_EATS: { printKitchen: false } } }),
        UBER_SANDBOX_CONFIRM_WRITE: storeId,
      },
      db,
      log: (record) => evidence.push(JSON.parse(record)),
      send: async (url, init) => {
        calls.push([url, init.method, init.redirect]);
        if (url.startsWith("https://sandbox-login.uber.com/")) return Response.json({ access_token: "fixture-token" });
        if (init.method === "GET") return Response.json({ store_id: storeId });
        return new Response(null, { status: state.status });
      },
    },
  };
}

test("publishes the approved snapshot for a recorded refresh and skips a repeat", async () => {
  const directory = await mkdtemp(join(tmpdir(), "norapp-refresh-"));
  try {
    const file = join(directory, "menu.json");
    await writeFile(file, JSON.stringify({ menus: [] }));
    const { options, calls, state, evidence } = fixture();
    const args = ["menu-refresh", "eats.store", "fixture-event", file];
    await validate(args, options);
    await validate(args, options);
    assert.deepEqual(calls.filter(([, method]) => method === "PUT"), [
      [`https://test-api.uber.com/v2/eats/stores/${storeId}/menus`, "PUT", "error"],
    ]);
    assert.equal(state.event.responseStatus, 204);
    assert.equal(evidence.at(-1).stage, "already_processed");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("rejects production or unconfirmed writes before contacting Uber", async () => {
  const { options, calls } = fixture();
  options.env.VERCEL_ENV = "production";
  await assert.rejects(() => validate(["store", "eats.store"], options), /identity/);
  delete options.env.VERCEL_ENV;
  delete options.env.UBER_SANDBOX_CONFIRM_WRITE;
  await assert.rejects(() => validate(["pos-unlink", "eats.store"], options), /Confirm this write/);
  assert.deepEqual(calls, []);
});

test("keeps a failed refresh pending and requires a recorded event before PUT", async () => {
  const directory = await mkdtemp(join(tmpdir(), "norapp-refresh-"));
  try {
    const file = join(directory, "menu.json");
    await writeFile(file, JSON.stringify({ menus: [] }));
    const { options, calls, state } = fixture();
    const args = ["menu-refresh", "eats.store", "fixture-event", file];
    state.status = 403;
    await assert.rejects(() => validate(args, options), /403/);
    assert.equal(state.event.processedAt, null);
    state.event = null;
    await assert.rejects(() => validate(args, options), /No matching signed/);
    assert.equal(calls.filter(([, method]) => method === "PUT").length, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("uses a separate read token to verify store identity before a write", async () => {
  const directory = await mkdtemp(join(tmpdir(), "norapp-store-write-"));
  try {
    const file = join(directory, "fixture.json");
    await writeFile(file, "{}");
    const { options } = fixture();
    const grants = [];
    options.send = async (url, init) => {
      if (url.startsWith("https://sandbox-login.uber.com/")) {
        const scope = init.body.get("scope");
        grants.push(scope);
        return Response.json({ access_token: scope });
      }
      if (init.method === "GET") {
        assert.equal(init.headers.authorization, "Bearer eats.store");
        return Response.json({ store_id: storeId });
      }
      assert.equal(init.method, "PATCH");
      assert.equal(init.headers.authorization, "Bearer fixture.write");
      return new Response(null, { status: 204 });
    };
    await validate(["pos-patch", "fixture.write", "-", file], options);
    assert.deepEqual(grants, ["fixture.write", "eats.store"]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("prepares 0.1 and preserves store IDs and webhook settings from the backup", () => {
  const snapshot = {
    integrator_brand_id: "fixture-brand",
    integrator_store_id: "fixture-store",
    merchant_store_id: "fixture-merchant",
    is_order_manager: true,
    response_only_field: "ignore",
    webhooks_config: {
      webhooks_version: "0.0",
      order_release_webhooks: { is_enabled: false },
    },
  };
  assert.deepEqual(preparePosRelink(snapshot), {
    integrator_brand_id: "fixture-brand",
    integrator_store_id: "fixture-store",
    merchant_store_id: "fixture-merchant",
    is_order_manager: true,
    webhooks_config: { webhooks_version: "0.1", order_release_webhooks: { is_enabled: false } },
  });
  assert.throws(() => preparePosRelink({}), /missing store identifier/);
});

test("preflight compares the backup with the live read without writing to Uber", async () => {
  const { options, evidence } = fixture();
  const payload = {
    integrator_brand_id: "fixture-brand",
    integrator_store_id: "fixture-store",
    merchant_store_id: "fixture-merchant",
  };
  options.db.$queryRaw = async () => [{ payload }];
  const methods = [];
  options.send = async (url, init) => {
    if (url.startsWith("https://sandbox-login.uber.com/")) return Response.json({ access_token: "fixture-token" });
    methods.push(init.method);
    return Response.json(payload);
  };
  await validate(["pos-preflight", "eats.store"], options);
  assert.deepEqual(methods, ["GET"]);
  assert.equal(evidence.at(-1).stage, "payload_compared");
  assert.doesNotMatch(JSON.stringify(evidence), /fixture-merchant/);
  options.db.$queryRaw = async () => [{ payload: { ...payload, merchant_store_id: "different" } }];
  await assert.rejects(() => validate(["pos-preflight", "eats.store"], options), /differ/);
});
