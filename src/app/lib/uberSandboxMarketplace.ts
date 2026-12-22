import { createHmac, timingSafeEqual } from "node:crypto";

type Obj = Record<string, unknown>;
type Config = { signingKey: string; clientId: string; clientSecret: string; uberStoreId: string; internalStoreId: string; internalToken: string };
type Dependencies = {
  fetch: typeof fetch;
  isSandboxStore: (id: string) => Promise<boolean>;
  ingest: (order: unknown, config: Config) => Promise<Response>;
  syncExistingOrder?: (orderId: string, eventType: "orders.cancel" | "orders.failure" | "orders.release") => Promise<"updated" | "unchanged" | "missing">;
  recordStoreEvent?: (event: { eventId: string; eventType: string; uberStoreId: string }) => Promise<boolean>;
  log: (reason: string, code?: number, eventId?: string, orderId?: string) => void;
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const eventKey = /^[a-zA-Z0-9_-]{1,100}$/;

function object(x: unknown): Obj {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("object");
  return x as Obj;
}
function bounded(x: unknown, max: number) {
  if (typeof x !== "string" || !x.trim() || x.trim().length > max) throw new Error("text");
  return x.trim();
}
function integer(x: unknown, max = 1_000_000, min = 0) {
  if (typeof x !== "number" || !Number.isInteger(x) || x < min || x > max) throw new Error("amount");
  return x;
}
function money(x: unknown) {
  const m = object(x);
  if (m.currency_code !== "EUR") throw new Error("currency");
  return integer(m.amount);
}
function list(x: unknown, max: number, min = 0): unknown[] {
  if (!Array.isArray(x) || x.length > max || x.length < min) throw new Error("list");
  return x;
}
async function raw(response: Request | Response, maximum: number) {
  if (!response.body) throw new Error("body");
  const reader = response.body.getReader();
  try {
    let count = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks);
      count += value.byteLength;
      if (count > maximum) {
        await reader.cancel();
        throw new RangeError("limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}
function parse(buf: Buffer): Obj { return object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf))); }

function normalize(order: Obj, orderId: string, uberStoreId: string) {
  if (order.id !== orderId || object(order.store).id !== uberStoreId || order.brand !== "UBER_EATS") throw new Error("order identity");
  if (order.current_state !== "CREATED" && order.current_state !== "ACCEPTED") return null;
  if (order.type !== "DELIVERY_BY_UBER" && order.type !== "PICK_UP") throw new Error("order type");
  const charges = object(object(order.payment).charges);
  if (charges.cash_amount_due != null && money(charges.cash_amount_due) !== 0) throw new Error("cash orders not supported");
  const items = list(object(order.cart).items, 100, 1).map((value) => {
    const item = object(value);
    const price = object(item.price);
    // Initial smoke-test support is for simple orders. Never drop modifiers or special requests.
    if (list(item.selected_modifier_groups ?? [], 100).length || list(item.special_requests ?? [], 100).length) throw new Error("options need mapping");
    return { name: bounded(item.title, 160), quantity: integer(item.quantity, 100, 1),
      unitPriceCents: money(price.unit_price), totalCents: money(price.total_price),
      note: item.special_instructions == null || item.special_instructions === "" ? null : bounded(item.special_instructions, 500) };
  });
  const subtotal = items.reduce((sum, item) => sum + item.totalCents, 0);
  const totalCents = money(charges.total);
  return { externalId: orderId, channel: order.type === "PICK_UP" ? "TAKEAWAY" : "DELIVERY",
    paid: true, items, totalCents,
    feesCents: Math.max(0, totalCents - subtotal), discountCents: Math.max(0, subtotal - totalCents),
    notes: "Pedido de prueba Uber Eats (sandbox). No preparar ni enviar." };
}

export async function receiveUberSandbox(request: Request, conf: Config, d: Dependencies) {
  const respond = (status: number, reason: string, eventId?: string, orderId?: string) => {
    d.log(reason, status, eventId, orderId);
    return new Response(null, { status });
  };
  // Uber can label a sandbox delivery "production". The route pins the app,
  // store and database and all authenticated calls use the sandbox hosts.
  const header = request.headers.get("x-uber-signature");
  if (!header) return respond(401, "signature_missing");
  const signature = /^(?:sha256=)?([a-f0-9]{64})$/i.exec(header.trim())?.[1];
  if (!signature) return respond(401, "signature_format");
  let body: Buffer;
  try { body = await raw(request, 64 * 1024); }
  catch (error) { return error instanceof RangeError ? respond(413, "body_too_large") : respond(400, "body_invalid"); }
  const matches = (key: string) => timingSafeEqual(createHmac("sha256", key).update(body).digest(), Buffer.from(signature, "hex"));
  const primary = matches(conf.signingKey);
  // Verified on a real delivery: only the primary webhook signing key
  // authenticates notifications. The client secret is OAuth-only.
  if (!primary) return respond(401, "signature_mismatch");
  let event: Obj, meta: Obj;
  try { event = parse(body); }
  catch { return respond(400, "notification_invalid"); }
  let eventId = event.event_id;
  const eventType = event.event_type;
  // Log only a constrained event name after HMAC verification; never payloads or identities.
  if (typeof eventType === "string" && /^[a-z_.]{1,60}$/.test(eventType) && eventType !== "orders.notification") {
    d.log("signed_event_type:" + eventType);
  }
  const storeEvent = typeof eventType === "string" && [
    "store.provisioned", "store.deprovisioned", "store.menu_refresh_request", "store.status.changed",
  ].includes(eventType);
  let eventStoreId: unknown;
  if (storeEvent && (event.store_id !== undefined || event.webhook_meta !== undefined)) {
    // Store lifecycle notifications have a different documented envelope
    // from orders.notification. Validate the independently signed app and store.
    let webhookMeta: Obj;
    try { webhookMeta = object(event.webhook_meta); }
    catch { return respond(400, "notification_invalid"); }
    if (webhookMeta.client_id !== conf.clientId) return respond(403, "sandbox_client_mismatch");
    eventId = webhookMeta.webhook_msg_uuid;
    eventStoreId = event.store_id;
    if (event.event_id !== undefined && event.event_id !== eventId) return respond(400, "notification_ids_invalid");
    if (event.meta !== undefined) {
      let legacy: Obj;
      try { legacy = object(event.meta); }
      catch { return respond(400, "notification_invalid"); }
      if ((legacy.user_id !== undefined && legacy.user_id !== eventStoreId) ||
          (legacy.resource_id !== undefined && legacy.resource_id !== eventStoreId)) {
        return respond(403, "sandbox_store_mismatch");
      }
    }
    meta = {};
  } else {
    try { meta = object(event.meta); }
    catch { return respond(400, "notification_invalid"); }
    eventStoreId = meta.user_id ?? (storeEvent ? meta.resource_id : undefined);
  }
  // A signed cancel/failure is authoritative for a known order in this isolated store.
  // Release still queries Uber. A different explicit store is always rejected.
  const statusEvent = ["orders.cancel", "orders.failure", "orders.release"].includes(eventType as string);
  if (statusEvent) {
    if (eventStoreId !== undefined && eventStoreId !== conf.uberStoreId) return respond(403, "sandbox_store_mismatch");
    const orderId = meta.resource_id;
    if (typeof eventId !== "string" || !eventKey.test(eventId) || typeof orderId !== "string" || !uuid.test(orderId)) return respond(400, "notification_ids_invalid");
    try {
      if (!d.syncExistingOrder || !await d.isSandboxStore(conf.internalStoreId)) return respond(503, "internal_sandbox_store_not_ready", eventId, orderId);
      const outcome = await d.syncExistingOrder(orderId, eventType as "orders.cancel" | "orders.failure" | "orders.release");
      return respond(200, outcome === "updated" ? "sandbox_order_status_updated" : outcome === "unchanged" ? "sandbox_order_status_unchanged" : "sandbox_order_not_imported", eventId, orderId);
    } catch { return respond(503, "sandbox_order_sync_pending", eventId, orderId); }
  }
  if (eventStoreId !== conf.uberStoreId) return respond(403, "sandbox_store_mismatch");
  if (storeEvent) {
    if (typeof eventId !== "string" || !eventKey.test(eventId)) return respond(400, "notification_ids_invalid");
    try {
      if (!d.recordStoreEvent || !await d.isSandboxStore(conf.internalStoreId)) {
        return respond(503, "internal_sandbox_store_not_ready", eventId);
      }
      const inserted = await d.recordStoreEvent({ eventId, eventType, uberStoreId: conf.uberStoreId });
      return respond(200, inserted ? "sandbox_store_event_recorded" : "sandbox_store_event_already_exists", eventId);
    } catch {
      return respond(503, "sandbox_store_event_record_failed", eventId);
    }
  }
  if (eventType !== "orders.notification") return respond(200, "other_signed_event_ignored");
  const orderId = meta.resource_id;
  if (typeof eventId !== "string" || !eventKey.test(eventId) || typeof orderId !== "string" || !uuid.test(orderId)) return respond(400, "notification_ids_invalid");
  d.log("signature_verified_primary", undefined, eventId, orderId);
  try {
    if (!await d.isSandboxStore(conf.internalStoreId)) return respond(503, "internal_sandbox_store_not_ready", eventId, orderId);
    // Never use resource_href from the event or redirect an authenticated request.
    const token = await d.fetch("https://sandbox-login.uber.com/oauth/v2/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(2500),
      body: new URLSearchParams({ client_id: conf.clientId, client_secret: conf.clientSecret,
        grant_type: "client_credentials", scope: "eats.order" }),
    });
    if (!token.ok) d.log("oauth_http", token.status, eventId, orderId);
    if (!token.ok) return respond(502, "uber_sandbox_token_failed", eventId, orderId);
    const bearer = bounded(parse(await raw(token, 16 * 1024)).access_token, 4096);
    const result = await d.fetch(`https://test-api.uber.com/v2/eats/order/${orderId}`, {
      redirect: "error", signal: AbortSignal.timeout(3000), headers: { authorization: `Bearer ${bearer}` },
    });
    if (!result.ok) d.log("order_http", result.status, eventId, orderId);
    if (!result.ok) return respond(502, "uber_sandbox_order_fetch_failed", eventId, orderId);
    let order;
    try { order = normalize(parse(await raw(result, 512 * 1024)), orderId, conf.uberStoreId); }
    catch { return respond(422, "sandbox_order_not_supported_or_mismatched", eventId, orderId); }
    if (!order) return respond(200, "inactive_order_ignored", eventId, orderId);
    const saved = await d.ingest(order, conf);
    if (saved.status !== 200 && saved.status !== 201) return respond(503, "norapp_ingestion_failed", eventId, orderId);
    return respond(200, saved.status === 201 ? "norapp_order_created" : "norapp_order_already_exists", eventId, orderId);
  } catch {
    return respond(503, "sandbox_processing_failed", eventId, orderId);
  }
}
