import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

if (process.env.VERCEL_ENV !== "preview") process.exit(0);

async function verifySandboxRead() {
  const { VERCEL_GIT_COMMIT_REF, UBER_SANDBOX_CLIENT_ID: client_id, UBER_SANDBOX_CLIENT_SECRET: client_secret, UBER_SANDBOX_UBER_STORE_ID: store } = process.env;
  if (VERCEL_GIT_COMMIT_REF !== "uber-sandbox-norapp-orders" || client_id !== "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94" || !client_secret || store !== "e4aacad4-c83c-4a09-9458-dd0b41527a5b") return console.log("Sandbox read: configuration mismatch");
  const opts = () => ({ redirect: "error", signal: AbortSignal.timeout(6000) });
  const auth = await fetch("https://sandbox-login.uber.com/oauth/v2/token", { ...opts(), method:"POST", body:new URLSearchParams({client_id,client_secret,grant_type:"client_credentials",scope:"eats.order"}) });
  console.log("Sandbox read: OAuth",auth.status);
  if (!auth.ok) return;
  const { access_token } = await auth.json();
  if (!access_token) return;
  const id = "10b985ec-1797-44aa-ba72-81c021fec648";
  const res = await fetch("https://test-api.uber.com/v2/eats/order/"+id,{ ...opts(), headers:{authorization:"Bearer "+access_token} });
  console.log("Sandbox read: order",res.status);
  if (!res.ok) return;
  const o = await res.json();
  console.log("Sandbox read: identity",o.id===id,o.store?.id===store,o.brand==="UBER_EATS","active",["ACCEPTED","CREATED"].includes(o.current_state),"mapped",!!o.cart?.items?.[0]?.price?.unit_price,!!o.payment?.charges?.total);
}
await verifySandboxRead().catch(()=>console.log("Sandbox read: network or parse error"));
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
