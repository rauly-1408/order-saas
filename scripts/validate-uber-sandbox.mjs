import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { readFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const branch = "uber-sandbox-norapp-orders";
const clientId = "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94";
const uberStore = "e4aacad4-c83c-4a09-9458-dd0b41527a5b";
const norappStore = "norapp-uber-sandbox-store";
const eats = `/v1/eats/stores/${uberStore}/pos_data`;
const delivery = `/v1/delivery/store/${uberStore}`;
const menu = `/v2/eats/stores/${uberStore}/menus`;
const orderIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const operations = {
  "eats-stores": ["GET", "/v1/eats/stores"],
  "delivery-stores": ["GET", "/v1/delivery/stores"],
  "store": ["GET", delivery],
  "pos-get": ["GET", eats],
  "pos-preflight": ["GET", eats],
  "pos-link": ["POST", eats, true],
  "pos-patch": ["PATCH", eats, true],
  "pos-unlink": ["DELETE", eats],
  menu: ["PUT", menu, true],
  "menu-get": ["GET", menu],
  "menu-refresh": ["PUT", menu, true],
  events: ["GET", null],
  item: ["POST", (id) => `${menu}/items/${encodeURIComponent(id)}`, true],
  status: ["GET", delivery + "/status"],
  "set-status": ["POST", delivery + "/update-store-status", true],
  "eats-order": ["GET", (id) => `/v2/eats/order/${id}`],
  "delivery-order": ["GET", (id) => `/v1/delivery/order/${id}`],
  "accept-pos": ["POST", (id) => `/v1/eats/orders/${id}/accept_pos_order`, true],
  ...Object.fromEntries(["accept", "deny", "cancel", "ready"].map((action) => [
    action, ["POST", (id) => `/v1/delivery/order/${id}/${action}`, false],
  ])),
};

export class ValidationError extends Error {}

const posFields = [
  "allowed_customer_requests", "integrator_brand_id", "integrator_store_id",
  "is_order_manager", "merchant_store_id", "require_manual_acceptance",
  "store_configuration_data", "webhooks_config",
];

export function preparePosRelink(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new ValidationError("Invalid pos_data snapshot");
  }
  for (const key of ["integrator_brand_id", "integrator_store_id", "merchant_store_id"]) {
    if (typeof snapshot[key] !== "string" || !snapshot[key].trim()) {
      throw new ValidationError(`Review missing store identifier: ${key}`);
    }
  }
  const webhook = snapshot.webhooks_config ?? {};
  if (typeof webhook !== "object" || Array.isArray(webhook)) {
    throw new ValidationError("Invalid saved webhook configuration");
  }
  const body = Object.fromEntries(posFields.filter((key) => Object.hasOwn(snapshot, key)).map((key) => [key, snapshot[key]]));
  body.webhooks_config = Object.fromEntries(
    ["order_release_webhooks", "schedule_order_webhooks", "delivery_status_webhooks"]
      .filter((key) => typeof webhook[key]?.is_enabled === "boolean")
      .map((key) => [key, { is_enabled: webhook[key].is_enabled }]),
  );
  body.webhooks_config.webhooks_version = "0.1";
  return body;
}

export async function validate(args, { env = process.env, db = new PrismaClient(), send = fetch, log = console.log, capture = false } = {}) {
  const [operation, scope, id = "-", file = "-"] = args;
  if (!Object.hasOwn(operations, operation) || (operation !== "events" && !/^[a-z][a-z0-9_.]*(?: [a-z][a-z0-9_.]*)*$/.test(scope ?? ""))) {
    throw new ValidationError("Usage: node scripts/validate-uber-sandbox.mjs OPERATION 'DOCUMENTED_SCOPE' [ID|-] [JSON_FILE|-]");
  }
  const [method, path, needsBody] = operations[operation];
  const orderOperation = typeof path === "function" && operation !== "item";
  if ((orderOperation && !orderIdPattern.test(id)) || (operation === "item" && !/^[a-zA-Z0-9._:-]{1,128}$/.test(id))) {
    throw new ValidationError("Missing or invalid sandbox order/item ID");
  }
  if (operation === "menu-refresh" && !/^[a-zA-Z0-9_-]{1,100}$/.test(id === "-" ? "" : id)) {
    throw new ValidationError("Provide the recorded menu refresh event ID");
  }
  if (env.VERCEL_ENV === "production" || env.UBER_SANDBOX_VALIDATION_BRANCH !== branch ||
      env.UBER_SANDBOX_CLIENT_ID !== clientId || env.UBER_SANDBOX_UBER_STORE_ID !== uberStore ||
      env.UBER_SANDBOX_NORAPP_STORE_ID !== norappStore || (operation !== "events" && !env.UBER_SANDBOX_CLIENT_SECRET) ||
      !env.UBER_SANDBOX_EXPECTED_DB_HOST || new URL(env.DATABASE_URL ?? "postgresql://missing.invalid").hostname !== env.UBER_SANDBOX_EXPECTED_DB_HOST) {
    throw new ValidationError("Sandbox identity or database configuration mismatch");
  }
  if (method !== "GET" && env.UBER_SANDBOX_CONFIRM_WRITE !== uberStore) {
    throw new ValidationError("Confirm this write using UBER_SANDBOX_CONFIRM_WRITE with the sandbox store ID");
  }
  if (needsBody && file === "-") throw new ValidationError("A documented JSON payload file is required");
  if ((method === "GET" || method === "DELETE") && file !== "-") throw new ValidationError("This operation takes no body");
  const body = file === "-" ? undefined : JSON.parse(await readFile(file, "utf8"));
  if (body !== undefined && (!body || typeof body !== "object" || Array.isArray(body))) {
    throw new ValidationError("The JSON payload must be an object");
  }
  // A local payload comparison is not proof of write entitlement or recovery.
  // Never run an unlink when the corresponding relink has not been preflighted.
  if (operation === "pos-unlink" && env.UBER_SANDBOX_RELINK_VERIFIED !== "0.1") {
    throw new ValidationError("Unlink blocked until the 0.1 relink contract and permissions have been verified");
  }

  try {
    const tenants = await db.tenant.findMany({ take: 2, select: { id: true, slug: true } });
    if (tenants.length !== 1 || tenants[0].slug !== "norapp-sandbox" || !await db.store.findFirst({
      where: { id: norappStore, tenantId: tenants[0].id, active: true }, select: { id: true },
    })) throw new ValidationError("Isolated NORAPP Sandbox tenant and store could not be verified");
    const settings = JSON.parse(env.MARKETPLACE_ORDER_CREDENTIALS ?? "{}");
    if (settings[norappStore]?.UBER_EATS?.printKitchen !== false) throw new ValidationError("Physical printing is not explicitly disabled");
    if (operation === "events") {
      const events = await db.$queryRaw`
        SELECT "eventId", "eventType", "receivedAt", "processedAt", "responseStatus"
        FROM "UberSandboxStoreEvent" WHERE "uberStoreId" = ${uberStore}
        ORDER BY "receivedAt" DESC LIMIT 100
      `;
      log(JSON.stringify(events));
      return;
    }
    const request = (url, init) => send(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
    const evidence = (stage, response) => log(JSON.stringify({
      time: new Date().toISOString(), operation, stage, status: response.status, storeId: uberStore,
      ...(orderOperation ? { orderId: id } : {}),
      ...(operation === "menu-refresh" ? { eventId: id } : {}),
    }));
    async function getToken(tokenScope, stage) {
      const result = await request("https://sandbox-login.uber.com/oauth/v2/token", {
        method: "POST",
        body: new URLSearchParams({ client_id: clientId, client_secret: env.UBER_SANDBOX_CLIENT_SECRET, grant_type: "client_credentials", scope: tokenScope }),
      });
      evidence(stage, result);
      if (!result.ok) throw new ValidationError("Sandbox OAuth rejected the requested scope or credentials");
      const { access_token: bearer } = await result.json();
      if (typeof bearer !== "string" || !bearer) throw new ValidationError("Sandbox OAuth response has no access token");
      return bearer;
    }

    const bearer = await getToken(scope, "oauth");
    async function call(pathname, verb = "GET", data, stage = "api", token = bearer) {
      const response = await request("https://test-api.uber.com" + pathname, {
        method: verb, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      evidence(stage, response);
      if (!response.ok) throw new ValidationError(`Uber sandbox ${stage} failed with HTTP ${response.status}`);
      if (verb !== "GET") return response.status;
      const value = await response.text();
      return value ? JSON.parse(value) : null;
    }

    if (method !== "GET") {
      const identityScope = orderOperation ? "eats.order" : "eats.store";
      const identityToken = scope.split(" ").includes(identityScope) ? bearer : await getToken(identityScope, "identity_oauth");
      const identity = await call(orderOperation ? `/v2/eats/order/${id}` : delivery, "GET", undefined, "identity", identityToken);
      if (orderOperation ? identity?.id !== id || identity?.store?.id !== uberStore || identity?.brand !== "UBER_EATS"
        : (identity?.store_id ?? identity?.id) !== uberStore) {
        throw new ValidationError("Uber sandbox resource identity mismatch");
      }
    }
    if (operation === "pos-preflight") {
      const [backup] = await db.$queryRaw`
        SELECT "payload" FROM "UberSandboxBackup"
        WHERE "resource" = 'pos-get' AND "uberStoreId" = ${uberStore}
      `;
      if (!backup) throw new ValidationError("No pos_data backup for this sandbox store");
      const live = await call(path);
      const candidate = preparePosRelink(backup.payload);
      const current = preparePosRelink(live);
      if (!isDeepStrictEqual(candidate, current)) {
        throw new ValidationError("Backup and current pos_data differ; review before relinking");
      }
      log(JSON.stringify({ operation, stage: "payload_compared", fields: Object.keys(candidate), webhooksVersion: "0.1" }));
      return;
    }
    if (operation === "menu-refresh") {
      await db.$transaction(async (tx) => {
        const [event] = await tx.$queryRaw`
          SELECT "processedAt", "responseStatus" FROM "UberSandboxStoreEvent"
          WHERE "eventId" = ${id} AND "uberStoreId" = ${uberStore}
            AND "eventType" = 'store.menu_refresh_request' FOR UPDATE
        `;
        if (!event) throw new ValidationError("No matching signed sandbox menu refresh event");
        if (event.processedAt) {
          evidence("already_processed", { status: event.responseStatus });
          return;
        }
        const status = await call(path, method, body, "menu_refresh");
        await tx.$executeRaw`
          UPDATE "UberSandboxStoreEvent" SET "processedAt" = CURRENT_TIMESTAMP, "responseStatus" = ${status}
          WHERE "eventId" = ${id}
        `;
      }, { timeout: 15_000 });
    } else {
      const result = await call(typeof path === "function" ? path(id) : path, method, body);
      if (capture && ["pos-get", "menu-get", "status"].includes(operation)) {
        if (!result || typeof result !== "object" || Array.isArray(result)) {
          throw new ValidationError("Unexpected sandbox backup response");
        }
        const payload = JSON.stringify(result);
        if (Buffer.byteLength(payload) > 2 * 1024 * 1024) throw new ValidationError("Sandbox backup response exceeds size limit");
        const inserted = await db.$executeRaw`
          INSERT INTO "UberSandboxBackup" ("resource", "uberStoreId", "payload")
          VALUES (${operation}, ${uberStore}, ${payload}::jsonb)
          ON CONFLICT ("resource", "uberStoreId") DO NOTHING
        `;
        evidence(inserted ? "backup_saved" : "backup_preserved", { status: 200 });
      }
      if (operation === "eats-order") {
        if (result?.id !== id || result?.store?.id !== uberStore || result?.brand !== "UBER_EATS") {
          throw new ValidationError("Uber sandbox order identity mismatch");
        }
        evidence("identity_verified", { status: 200 });
      }
      if (operation === "eats-stores" || operation === "delivery-stores") {
        const stores = Array.isArray(result) ? result : result?.stores;
        if (!Array.isArray(stores) || !stores.some((store) => (store?.store_id ?? store?.id) === uberStore)) {
          throw new ValidationError("Uber sandbox store not found in this response");
        }
        evidence("identity_verified", { status: 200 });
      }
    }
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) validate(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof ValidationError ? error.message : "Sandbox validation stopped before completion. Check the last recorded stage.");
  process.exitCode = 1;
});
