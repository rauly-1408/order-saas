import { createHmac, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_EVENT_ID_LENGTH = 100;

export async function POST(request: Request) {
  // This is a connectivity check, never an order processor.
  // Never enable it in the production deployment.
  const secret = process.env.UBER_EATS_SANDBOX_CLIENT_SECRET;
  const storeId = process.env.UBER_EATS_SANDBOX_STORE_ID;
  if (process.env.VERCEL_ENV !== "preview" || !secret || !storeId) {
    return new Response(null, { status: 404 });
  }

  const signature = request.headers.get("x-uber-signature");
  if (request.headers.get("x-environment") !== "sandbox" || !signature || !/^[a-f0-9]{64}$/.test(signature)) {
    return new Response(null, { status: 401 });
  }
  if (!request.body) return new Response(null, { status: 400 });

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }

  const body = Buffer.concat(chunks);
  const expected = createHmac("sha256", secret).update(body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
    return new Response(null, { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    return new Response(null, { status: 400 });
  }

  const { event_type, event_id, meta } = event as Record<string, unknown>;
  if (event_type !== "orders.notification") return new Response(null, { status: 422 });
  if (!meta || typeof meta !== "object" || !("user_id" in meta) || meta.user_id !== storeId) {
    return new Response(null, { status: 403 });
  }
  if (typeof event_id !== "string" || event_id.length > MAX_EVENT_ID_LENGTH || !/^[a-zA-Z0-9_-]+$/.test(event_id)) {
    return new Response(null, { status: 400 });
  }

  // No payloads, store IDs, customer data, or credentials in logs.
  console.info("Uber Eats sandbox: signed order notification received", { eventId: event_id });
  return new Response(null, { status: 200 });
}
