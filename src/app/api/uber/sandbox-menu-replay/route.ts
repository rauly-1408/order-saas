import { createHash, timingSafeEqual } from "node:crypto";
import { readUberSandboxConfig } from "@/app/lib/uberSandboxConfig";
import { processSandboxMenuRefresh } from "@/app/lib/uberSandboxMenuRefresh";
export const runtime = "nodejs";
export const maxDuration = 25;
// Short-lived sandbox-only operator for the already recorded real events.
// The raw one-time random token is never committed or placed in a URL.
const expiry = 1798054244075;
const expected = "03a87f7beb3940eabf3336b8da2909e45f1b805a26f4055fd6cd2ee742ffe021";
const enabled = () => Date.now() < expiry && !!readUberSandboxConfig();
const headers = { "cache-control": "no-store", "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'" };
export function GET() {
  if (!enabled()) return new Response(null, {status:404});
  return new Response('<!doctype html><meta charset="utf-8"><title>NORAPP Sandbox · Actualizar menú</title><h1>NORAPP Sandbox</h1><p>Procesar únicamente solicitudes de carta firmadas y pendientes de la tienda de pruebas.</p><form method="post"><label>Token temporal <input type="password" name="token" autocomplete="off" required></label><button>Procesar avisos pendientes</button></form>', {headers});
}
export async function POST(request: Request) {
  const config = readUberSandboxConfig();
  if (!enabled() || !config) return new Response(null,{status:404});
  // Same-origin form submission; reject cross-origin attempts and long input.
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null,{status:403});
  const form = await request.formData();
  const token = form.get("token");
  if (typeof token !== "string" || token.length !== 64 || !timingSafeEqual(createHash("sha256").update(token).digest(),Buffer.from(expected,"hex"))) return new Response(null,{status:403});
  try { const result = await processSandboxMenuRefresh(config); return Response.json(result,{headers:{"cache-control":"no-store"}}); }
  catch (error) { const msg = error instanceof Error ? error.message : ""; const code = error && typeof error === "object" && "code" in error ? String(error.code) : ""; const safe = /^(menu_|sandbox_|invalid_|empty_|missing_|upload_http_|verify_http_|oauth_|identity_)[a-z0-9_]+$/.test(msg) ? msg : /^P[0-9]{4}$/.test(code) ? code : "unknown"; console.warn("Uber Sandbox menu pending", {reason:safe}); return Response.json({error:"sandbox_menu_pending",reason:safe},{status:503,headers:{"cache-control":"no-store"}}); }
}
