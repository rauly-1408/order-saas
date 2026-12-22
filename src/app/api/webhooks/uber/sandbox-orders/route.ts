import { syncSandboxOrder } from "@/app/lib/uberSandboxOrderStatus";
import { readUberSandboxConfig } from "@/app/lib/uberSandboxConfig";
import { prisma } from "@/app/lib/prisma";
import { receiveUberSandbox } from "@/app/lib/uberSandboxMarketplace";
import { POST as ingestMarketplace } from "@/app/api/webhooks/marketplaces/[storeId]/[source]/route";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(request: Request) {
  const config = readUberSandboxConfig();
  if (!config) return new Response(null, { status: 404 });
  return receiveUberSandbox(request, config, {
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
    syncExistingOrder: async (orderId) => {
      const existing = await prisma.order.findFirst({ where: { storeId: config.internalStoreId, source: "UBER_EATS", marketplaceOrderId: orderId, tenant: { slug: "norapp-sandbox" } }, select: { id: true, status: true } });
      if (!existing) return false;
      if (["CANCELLED", "DELIVERED"].includes(existing.status)) return true;
      const confirmed = await syncSandboxOrder(config, orderId, existing.status, "UBER_SYNC");
      if (confirmed.status !== existing.status) await prisma.order.updateMany({ where: { id: existing.id, storeId: config.internalStoreId, source: "UBER_EATS", status: existing.status }, data: { status: confirmed.status } });
      return true;
    },
    log: (reason, status, eventId, orderId) => console.info("Uber Eats sandbox webhook", { reason, status, eventId, orderId }),
  });
}
