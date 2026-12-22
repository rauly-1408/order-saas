// Sandbox-only order state mapping. Callers must validate readUberSandboxConfig and the local store/tenant.
type Config = { clientId: string; clientSecret: string; uberStoreId: string };
type LocalStatus = "CREATED" | "ACCEPTED" | "PREPARING" | "READY" | "DELIVERING" | "DELIVERED" | "CANCELLED";
type Remote = { current_state: string; placed_at?: string; deliveries?: { current_state?: string }[] };
type Outcome = { status: LocalStatus; message?: string };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const active: LocalStatus[] = ["CREATED", "ACCEPTED", "PREPARING", "READY", "DELIVERING"];
export class SandboxOrderError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
async function json(response: Response, max = 512 * 1024) {
  const reader = response.body?.getReader();
  if (!reader) throw new SandboxOrderError(502, "Uber devolvió una respuesta vacía");
  let size = 0; const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error("response limit"); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { reader.releaseLock(); }
}
async function token(config: Config, http: typeof fetch) {
  const r = await http("https://sandbox-login.uber.com/oauth/v2/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(2500),
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: "client_credentials", scope: "eats.order" }),
  });
  if (!r.ok) throw new SandboxOrderError(502, "No se pudo autorizar la consulta de Uber Sandbox");
  const t = (await json(r, 16 * 1024)).access_token;
  if (typeof t !== "string" || !t || t.length > 4096) throw new SandboxOrderError(502, "Token de Uber no válido");
  return t;
}
async function call(http: typeof fetch, bearer: string, path: string, body?: object) {
  return http("https://test-api.uber.com" + path, { method: body === undefined ? "GET" : "POST", redirect: "error",
    signal: AbortSignal.timeout(3000), headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function readRemote(config: Config, http: typeof fetch, bearer: string, id: string): Promise<Remote> {
  const r = await call(http, bearer, `/v2/eats/order/${id}`);
  if (r.status === 404) {
    // A missing active order alone is not proof of cancellation.
    const list = await call(http, bearer, `/v1/eats/stores/${config.uberStoreId}/canceled-orders`);
    if (list.ok) {
      const data = await json(list);
      if (Array.isArray(data.orders) && data.orders.some((o: unknown) => !!o && typeof o === "object" && "id" in o && o.id === id && "current_state" in o && o.current_state === "CANCELED")) return { current_state: "CANCELED" };
    }
    throw new SandboxOrderError(409, "Uber no devuelve el pedido activo ni confirma su cancelación");
  }
  if (!r.ok) throw new SandboxOrderError(502, `Consulta de pedido Uber: HTTP ${r.status}`);
  const data = await json(r);
  if (data.id !== id || data.store?.id !== config.uberStoreId || data.brand !== "UBER_EATS") throw new SandboxOrderError(403, "Pedido no pertenece a la tienda Sandbox");
  return data;
}
export function localFromUber(remote: Remote, current: LocalStatus, now = Date.now()): Outcome {
  if (!active.includes(current)) return { status: current };
  if (remote.current_state === "CANCELED") return { status: "CANCELLED" };
  if (remote.current_state === "FINISHED") return { status: "DELIVERED" };
  if (remote.current_state === "DENIED") {
    const placed = Date.parse(remote.placed_at ?? "");
    // Uber's tablet can still override a denial during the acceptance window.
    if (Number.isFinite(placed) && now - placed >= 12 * 60_000) return { status: "CANCELLED" };
    return { status: current, message: "Uber ha rechazado el pedido; pendiente del cierre definitivo." };
  }
  if (remote.current_state === "ACCEPTED") {
    if (remote.deliveries?.some(d => d.current_state === "EN_ROUTE_TO_DROPOFF" || d.current_state === "COMPLETED") && current !== "DELIVERING") return { status: "DELIVERING" };
    return { status: current === "CREATED" ? "ACCEPTED" : current };
  }
  return { status: current, ...(remote.current_state === "CREATED" ? {} : { message: "Estado remoto todavía no confirmado." }) };
}
export async function syncSandboxOrder(config: Config, id: string, current: string, desired: string, http: typeof fetch = fetch): Promise<Outcome> {
  if (!uuid.test(id) || !active.includes(current as LocalStatus)) throw new SandboxOrderError(409, "Pedido de prueba no activo");
  const local = current as LocalStatus;
  const bearer = await token(config, http);
  const remote = await readRemote(config, http, bearer, id);
  const synced = localFromUber(remote, local);
  if (desired === "UBER_SYNC" || synced.status === "CANCELLED" || synced.status === "DELIVERED") return synced;
  if (remote.current_state === "DENIED") return synced;
  if (desired === "ACCEPTED" || desired === "PREPARING") {
    if (remote.current_state === "CREATED") {
      const r = await call(http, bearer, `/v1/eats/orders/${id}/accept_pos_order`, { reason: "NORAPP Sandbox" });
      if (!r.ok) throw new SandboxOrderError(502, `Uber no aceptó el pedido (HTTP ${r.status})`);
    } else if (remote.current_state !== "ACCEPTED" || synced.status === "DELIVERING") throw new SandboxOrderError(409, "Uber no permite aceptar este pedido");
    return { status: desired };
  }
  if (desired === "READY" && remote.current_state === "ACCEPTED" && synced.status !== "DELIVERING") {
    const r = await call(http, bearer, `/v1/delivery/order/${id}/ready`, {});
    if (!r.ok) throw new SandboxOrderError(502, `Uber no confirmó el pedido listo (HTTP ${r.status})`);
    return { status: "READY" };
  }
  if (desired === "CANCELLED" && ["CREATED", "ACCEPTED"].includes(remote.current_state)) {
    const deny = remote.current_state === "CREATED";
    const path = `/v1/delivery/order/${id}/${deny ? "deny" : "cancel"}`;
    const r = await call(http, bearer, path, deny ? { deny_reason: { type: "OTHER", info: "NORAPP Sandbox" } } : { cancellation_reason: { type: "OTHER", info: "NORAPP Sandbox" } });
    if (!r.ok) throw new SandboxOrderError(502, `Uber no confirmó la anulación (HTTP ${r.status})`);
    if (!deny) return { status: "CANCELLED" };
    return { status: local, message: "Uber recibió el rechazo. Pulsa Sincronizar Uber para confirmar el cierre." };
  }
  if (desired === "DELIVERING" && synced.status === "DELIVERING") return synced;
  throw new SandboxOrderError(409, "Confirma el estado de reparto o entrega con Sincronizar Uber; lo controla Uber.");
}
