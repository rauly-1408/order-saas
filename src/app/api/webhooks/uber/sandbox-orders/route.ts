import { prisma } from "@/app/lib/prisma";
import { receiveUberSandbox } from "@/app/lib/uberSandboxMarketplace";
import { POST as ingestMarketplace } from "@/app/api/webhooks/marketplaces/[storeId]/[source]/route";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(request: Request) {
  const { VERCEL_ENV, UBER_SANDBOX_INGEST_ENABLED, UBER_SANDBOX_SIGNING_KEY, UBER_SANDBOX_CLIENT_ID,
    UBER_SANDBOX_CLIENT_SECRET, UBER_SANDBOX_UBER_STORE_ID, UBER_SANDBOX_NORAPP_STORE_ID,
    UBER_SANDBOX_EXPECTED_DB_HOST, DATABASE_URL, MARKETPLACE_ORDER_CREDENTIALS } = process.env;
  if (VERCEL_ENV !== "preview" || UBER_SANDBOX_INGEST_ENABLED !== "1" ||
      !UBER_SANDBOX_SIGNING_KEY || !UBER_SANDBOX_CLIENT_ID || !UBER_SANDBOX_CLIENT_SECRET ||
      !UBER_SANDBOX_UBER_STORE_ID || !UBER_SANDBOX_NORAPP_STORE_ID || !UBER_SANDBOX_EXPECTED_DB_HOST ||
      !DATABASE_URL || !MARKETPLACE_ORDER_CREDENTIALS) return new Response(null, { status: 404 });
  if (UBER_SANDBOX_CLIENT_ID !== "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94" ||
      UBER_SANDBOX_UBER_STORE_ID !== "e4aacad4-c83c-4a09-9458-dd0b41527a5b" ||
      UBER_SANDBOX_NORAPP_STORE_ID !== "norapp-uber-sandbox-store") return new Response(null, { status: 404 });
  let internalToken: string;
  try {
    if (new URL(DATABASE_URL).hostname !== UBER_SANDBOX_EXPECTED_DB_HOST) return new Response(null, { status: 404 });
    const settings = JSON.parse(MARKETPLACE_ORDER_CREDENTIALS);
    if (!Object.hasOwn(settings, UBER_SANDBOX_NORAPP_STORE_ID)) return new Response(null, { status: 404 });
    const entry = settings[UBER_SANDBOX_NORAPP_STORE_ID]?.UBER_EATS;
    if (entry?.printKitchen !== false || typeof entry.token !== "string" || entry.token.length < 32 || entry.token.length > 250) return new Response(null, { status: 404 });
    internalToken = entry.token;
  } catch { return new Response(null, { status: 404 }); }
  return receiveUberSandbox(request, {
    signingKey: UBER_SANDBOX_SIGNING_KEY, clientId: UBER_SANDBOX_CLIENT_ID, clientSecret: UBER_SANDBOX_CLIENT_SECRET,
    uberStoreId: UBER_SANDBOX_UBER_STORE_ID, internalStoreId: UBER_SANDBOX_NORAPP_STORE_ID, internalToken,
  }, {
    fetch: globalThis.fetch,
    isSandboxStore: async (id) => Boolean(await prisma.store.findFirst({
      where: { id, active: true, tenant: { slug: "norapp-sandbox" } }, select: { id: true },
    })),
    // Use the existing adapter and its database idempotency as an internal call, never via a mutable URL.
    ingest: (order, c) => ingestMarketplace(new Request("http://localhost", {
      method: "POST", headers: { authorization: `Bearer ${c.internalToken}`, "content-type": "application/json" },
      body: JSON.stringify(order),
    }), { params: Promise.resolve({ storeId: c.internalStoreId, source: "UBER_EATS" }) }),
    recordStoreEvent: async ({ eventId, eventType, uberStoreId }) => {
      const inserted = await prisma.$executeRaw`
        INSERT INTO "UberSandboxStoreEvent" ("eventId", "eventType", "uberStoreId")
        VALUES (${eventId}, ${eventType}, ${uberStoreId})
        ON CONFLICT ("eventId") DO NOTHING
      `;
      return inserted === 1;
    },
    log: (reason, status, eventId, orderId) => console.info("Uber Eats sandbox webhook", { reason, status, eventId, orderId }),
  });
}
