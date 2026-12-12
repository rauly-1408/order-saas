import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

if (process.env.VERCEL_ENV !== "preview") process.exit(0);
if (process.env.UBER_SANDBOX_BOOTSTRAP !== "1") {
  console.log("NORAPP sandbox bootstrap skipped: no opt-in in this preview.");
  process.exit(0);
}
if (process.env.VERCEL_GIT_COMMIT_REF && process.env.VERCEL_GIT_COMMIT_REF !== "uber-sandbox-norapp-orders") throw new Error("Wrong branch for sandbox bootstrap");
console.log("NORAPP sandbox bootstrap opted in.");

const target = new URL(process.env.DATABASE_URL ?? "");
const expected = "ep-delicate-cake-bhi4drll.c-10.eu-central-1.aws.neon.tech";
const role = "norapp_sandbox_runner";
const slug = "norapp-sandbox";
const storeId = "norapp-uber-sandbox-store";
const nextPassword = process.env.UBER_SANDBOX_NEXT_DATABASE_PASSWORD ?? "";
if (target.hostname !== expected || target.hostname !== process.env.UBER_SANDBOX_EXPECTED_DB_HOST ||
    target.pathname !== "/neondb" || target.username !== role || target.protocol !== "postgresql:" ||
    !/^[0-9A-Za-z_-]{30,120}$/.test(nextPassword)) throw new Error("Sandbox bootstrap refused: unexpected connection");
const db = new PrismaClient({ datasourceUrl: target.toString() });
try {
  const [who] = await db.$queryRaw`SELECT current_user AS username, current_database() AS db, to_regclass('public."Tenant"') IS NOT NULL AS seeded`;
  if (who.username !== role || who.db !== "neondb") throw new Error("Unexpected database identity");
  if (who.seeded && (await db.tenant.count({ where: { slug: { not: slug } } })) !== 0) throw new Error("Unexpected tenant in test database");
  const push = spawnSync("npx", ["prisma", "db", "push", "--skip-generate"], { stdio: "pipe",
    env: { ...process.env, DIRECT_URL: target.toString() } });
  if (push.status !== 0) throw Object.assign(new Error("Prisma could not initialize test database"),
    { code: (String(push.stderr).match(/\bP\d{4}\b/) ?? [])[0] });
  const tenant = await db.tenant.upsert({ where: { slug }, update: {}, create: { name: "NORAPP Sandbox", slug } });
  await db.store.upsert({ where: { id: storeId }, update: {}, create: { id: storeId, name: "Uber Eats Sandbox", tenantId: tenant.id } });
  if (decodeURIComponent(target.password) !== nextPassword) await db.$executeRawUnsafe("ALTER ROLE norapp_sandbox_runner PASSWORD '" + nextPassword + "'");
  console.log("NORAPP sandbox schema, test tenant and store verified; credential rotated.");
} catch (error) {
  console.error("NORAPP sandbox bootstrap failed:", error?.code ?? error?.name ?? "unknown");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
