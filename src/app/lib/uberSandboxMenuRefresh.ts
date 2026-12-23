import { publishSandboxMenu } from "./uberSandboxMenu";
import { readUberSandboxConfig } from "./uberSandboxConfig";
import { prisma } from "./prisma";
/** The receipt is inserted before processing. A failed PUT/GET leaves events
 * pending, and an Uber retry can process them again. One transaction locks
 * the store; all pending events in this batch share the same menu version. */
export async function processSandboxMenuRefresh(config: NonNullable<ReturnType<typeof readUberSandboxConfig>>) {
  return prisma.$transaction(async tx => {
    const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtext(${"uber-menu:" + config.uberStoreId})) AS locked
    `;
    if (!lock?.locked) throw new Error("menu_refresh_busy");
    const local = await tx.store.findFirst({ where: { id: config.internalStoreId, active: true,
      tenant: { slug: "norapp-sandbox" } }, select: { id: true } });
    if (!local) throw new Error("sandbox_mismatch");
    const pending = await tx.$queryRaw<{ eventId: string }[]>`
      SELECT "eventId" FROM "UberSandboxStoreEvent" WHERE "uberStoreId" = ${config.uberStoreId}
      AND "eventType" = 'store.menu_refresh_request' AND "processedAt" IS NULL
      ORDER BY "receivedAt" LIMIT 100 FOR UPDATE
    `;
    if (!pending.length) return { count: 0 };
    // This is the explicitly maintained Sandbox-only menu snapshot, separate
    // from the immutable menu-get backup. Never publish an empty catalog.
    const [source] = await tx.$queryRaw<{ payload: unknown }[]>`
      SELECT payload FROM "UberSandboxBackup" WHERE "resource" = 'menu-current'
      AND "uberStoreId" = ${config.uberStoreId} FOR SHARE
    `;
    if (!source) throw new Error("menu_current_missing");
    const responseStatus = await publishSandboxMenu(config, source.payload);
    const count = await tx.uberSandboxStoreEvent.updateMany({ where: {
      uberStoreId: config.uberStoreId, receivedAt: { lte: new Date() },
      eventType: "store.menu_refresh_request", processedAt: null,
    }, data: { processedAt: new Date(), responseStatus } });
    console.info("Uber Sandbox menu refresh verified", { count: count.count, responseStatus });
    return { count: count.count, responseStatus };
  }, { timeout: 20_000 });
}

