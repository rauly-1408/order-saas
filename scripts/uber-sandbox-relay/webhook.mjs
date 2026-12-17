import { waitUntil } from "@vercel/functions";
export const config = { runtime: "edge" };

export default async function handle(req) {
  const reply = status => new Response(null, { status });
  if (req.method !== "POST") return reply(405);
  const access = process.env.NORAPP_PREVIEW_ACCESS;
  if (!access) return reply(503);
  const env = req.headers.get("x-environment");
  const sig = req.headers.get("x-uber-signature");
  console.info("sandbox ingress", {
    environment: env === null ? "missing" : env.toLowerCase() === "sandbox" ? "sandbox" : "other",
    signature: !sig ? "missing" : /^(sha256=)?[a-f0-9]{64}$/i.test(sig) ? "hex" : "other"
  });
  const body = await req.arrayBuffer();
  if (body.byteLength > 65536) return reply(413);
  const headers = new Headers({ "content-type": req.headers.get("content-type") || "application/json",
    "x-vercel-protection-bypass": access });
  for (const name of ["x-environment", "x-uber-signature"]) {
    if (req.headers.has(name)) headers.set(name, req.headers.get(name));
  }
  async function send(phase) {
    try {
      const res = await fetch("https://order-saas-git-uber-sandbox-norapp-orders-rauly-1408s-projects.vercel.app/api/webhooks/uber/sandbox-orders",
        { method: "POST", redirect: "manual", headers, body, signal: AbortSignal.timeout(14000) });
      console.info("sandbox " + phase, res.status);
      return res.status >= 300 && res.status < 400 ? 502 : res.status;
    } catch { console.warn("sandbox upstream unavailable"); return 503; }
  }
  const status = await send("forward");
  const replayEvent = process.env.UBER_SANDBOX_REPLAY_EVENT_ID;
  if (status === 200 && replayEvent && process.env.VERCEL_ENV === "preview") {
    try {
      const event = JSON.parse(new TextDecoder().decode(body));
      if (event.event_type === "orders.notification" && event.event_id === replayEvent) {
        waitUntil(send("replay"));
      }
    } catch {
      // The forward response remains authoritative.
    }
  }
  return reply(status);
}
