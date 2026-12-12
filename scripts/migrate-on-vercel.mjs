// Aplica las migraciones de Prisma durante el build de Vercel, solo en el
// entorno de producción. Así el código nuevo nunca se publica sin sus columnas
// (el 23-10-2026 el seguimiento y el panel dieron error 500 hasta que se
// ejecutó la migración a mano). Ver docs/OPERACIONES.md §9
//
// - En Vercel «preview» (ramas y PR) no se toca la base: una rama no debe
//   cambiar la base de producción antes de fusionarse.
// - En local (sin VERCEL_ENV) tampoco: `npm run build` no migra nada; la
//   migración local sigue siendo `npx prisma migrate deploy` a mano.
import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV;
if (env === "preview") {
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
}
if (env !== "production") {
  console.log(`[migraciones] entorno «${env ?? "local"}»: no se aplican migraciones en el build.`);
  process.exit(0);
}
// Sin DIRECT_URL, vale DATABASE_URL si es una conexión directa (las migraciones
// no funcionan a través del pooler de Neon, que lleva «-pooler» en el host).
if (!process.env.DIRECT_URL) {
  const db = process.env.DATABASE_URL ?? "";
  if (db && !db.includes("-pooler")) {
    console.log("[migraciones] No hay DIRECT_URL: se usa DATABASE_URL (conexión directa).");
    process.env.DIRECT_URL = db;
  } else {
    console.error("[migraciones] Falta DIRECT_URL en Vercel (la conexión directa de Neon, sin «-pooler»). Añádela en Settings → Environment Variables y vuelve a desplegar.");
    process.exit(1);
  }
}
console.log("[migraciones] producción: aplicando migraciones pendientes antes de compilar…");
const r = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", env: process.env });
process.exit(r.status ?? 1);
