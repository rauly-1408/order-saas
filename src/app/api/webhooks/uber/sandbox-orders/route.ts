import { processSandboxMenuRefresh } from "@/app/lib/uberSandboxMenuRefresh";
import { syncSandboxOrder } from "@/app/lib/uberSandboxOrderStatus";
import { readUberSandboxConfig } from "@/app/lib/uberSandboxConfig";
import { prisma } from "@/app/lib/prisma";
import { receiveUberSandbox } from "@/app/lib/uberSandboxMarketplace";
import { POST as ingestMarketplace } from "@/app/api/webhooks/marketplaces/[storeId]/[source]/route";

export const runtime = "nodejs";
export const maxDuration = 25;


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
      if (eventType === "store.menu_refresh_request") await processSandboxMenuRefresh(config);
      return inserted === 1;
    },
    syncExistingOrder: async (orderId, eventType) => {
      const existing = await prisma.order.findFirst({ where: { storeId: config.internalStoreId, source: "UBER_EATS", marketplaceOrderId: orderId, tenant: { slug: "norapp-sandbox" } }, select: { id: true, status: true } });
      if (!existing) return "missing";
      if (["CANCELLED", "DELIVERED"].includes(existing.status)) return "unchanged";
      // Uber documents both events as terminal cancellation; the signed notice
      // closes the acceptance window even if v2 still briefly returns CREATED/DENIED.
      // No payment, stock, print or accounting operation is performed in this test store.
      const target = eventType === "orders.cancel" || eventType === "orders.failure"
        ? "CANCELLED" as const
        : (await syncSandboxOrder(config, orderId, existing.status, "UBER_SYNC")).status;
      if (target === existing.status) return "unchanged";
      const changed = await prisma.order.updateMany({ where: {
        id: existing.id, storeId: config.internalStoreId, source: "UBER_EATS",
        marketplaceOrderId: orderId, tenant: { slug: "norapp-sandbox" },
        status: eventType === "orders.release" ? existing.status : { in: ["CREATED", "ACCEPTED", "PREPARING", "READY", "DELIVERING"] },
      }, data: { status: target } });
      return changed.count === 1 ? "updated" : "unchanged";
    },
    log: (reason, status, eventId, orderId) => console.info("Uber Eats sandbox webhook", { reason, status, eventId, orderId }),
  });
}
