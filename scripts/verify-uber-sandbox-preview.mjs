import { readFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { validate, ValidationError } from "./validate-uber-sandbox.mjs";

const branch = "uber-sandbox-norapp-orders";
const env = process.env;
if (env.VERCEL_ENV !== "preview" || env.VERCEL_GIT_COMMIT_REF !== branch) process.exit(0);

const storeId = "norapp-uber-sandbox-store";
const expectedHost = "ep-delicate-cake-bhi4drll.c-10.eu-central-1.aws.neon.tech";
try {
  const url = new URL(env.DATABASE_URL);
  const credentials = JSON.parse(env.MARKETPLACE_ORDER_CREDENTIALS ?? "{}");
  if (url.protocol !== "postgresql:" || url.hostname !== expectedHost ||
      env.UBER_SANDBOX_EXPECTED_DB_HOST !== expectedHost || url.username !== "norapp_sandbox_runner" ||
      url.pathname !== "/neondb" || env.UBER_SANDBOX_NORAPP_STORE_ID !== storeId ||
      credentials[storeId]?.UBER_EATS?.printKitchen !== false) {
    throw new Error("Sandbox identity");
  }

  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    await db.$transaction(async (tx) => {
      const [identity] = await tx.$queryRaw`SELECT current_user AS role, current_database() AS database`;
      const tenants = await tx.tenant.findMany({ take: 2, select: { id: true, slug: true } });
      if (identity?.role !== "norapp_sandbox_runner" || identity?.database !== "neondb" ||
          tenants.length !== 1 || tenants[0].slug !== "norapp-sandbox" ||
          !await tx.store.findFirst({ where: { id: storeId, tenantId: tenants[0].id, active: true }, select: { id: true } })) {
        throw new Error("Sandbox isolation");
      }
      const migration = new URL("../prisma/migrations/20261213090000_uber_sandbox_store_events/migration.sql", import.meta.url);
      const sql = await readFile(migration, "utf8");
      await tx.$executeRawUnsafe(sql.replace('CREATE TABLE "UberSandboxStoreEvent"', 'CREATE TABLE IF NOT EXISTS "UberSandboxStoreEvent"'));
      await tx.$executeRaw`
        CREATE TABLE IF NOT EXISTS "UberSandboxBackup" (
          "resource" TEXT NOT NULL,
          "uberStoreId" TEXT NOT NULL,
          "payload" JSONB NOT NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY ("resource", "uberStoreId")
        )
      `;
      await tx.$queryRaw`
        SELECT "eventId", "eventType", "uberStoreId", "receivedAt", "processedAt", "responseStatus"
        FROM "UberSandboxStoreEvent" LIMIT 0
      `;
    });
    console.log("Uber sandbox migration applied and event table verified.");
  } finally {
    await db.$disconnect();
  }

  const sandboxEnv = { ...env, UBER_SANDBOX_VALIDATION_BRANCH: branch };
  for (const [operation, scope] of [
    ["pos-get", "eats.store"],
    ["menu-get", "eats.store"],
    ["status", "eats.store"],
    ["pos-preflight", "eats.store"],
  ]) {
    try {
      await validate([operation, scope], { env: sandboxEnv, capture: true });
    } catch (error) {
      if (operation === "pos-preflight" && error instanceof ValidationError) {
        console.log(`Uber sandbox pos-preflight: ${error.message}`);
      }
      console.log(`Uber sandbox read ${operation} did not complete. See recorded HTTP status when available.`);
    }
  }
} catch (error) {
  console.error("Uber sandbox migration stopped:", error?.code ?? error?.name ?? "unknown");
  process.exitCode = 1;
}
