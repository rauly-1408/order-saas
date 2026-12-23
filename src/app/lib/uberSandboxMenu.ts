import { isDeepStrictEqual } from "node:util";

type Config = { clientId: string; clientSecret: string; uberStoreId: string };
type Menu = Record<string, unknown>;

// This helper can only be used by the isolated sandbox receiver.
const sandboxStore = "e4aacad4-c83c-4a09-9458-dd0b41527a5b";
const sandboxClient = "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94";
const host = "https://test-api.uber.com";

export function sandboxMenuPayload(value: unknown): Menu {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("missing_menu");
  const m = value as Menu;
  for (const key of ["menus", "categories", "items"]) {
    if (!Array.isArray(m[key]) || !(m[key] as unknown[]).length) throw new Error("empty_menu");
  }
  if (m.modifier_groups != null && !Array.isArray(m.modifier_groups)) throw new Error("invalid_modifiers");
  if (Buffer.byteLength(JSON.stringify(m)) > 2 * 1024 * 1024) throw new Error("menu_too_large");
  // GET omits the required ITEM type and returns null for empty groups.
  // Normalise only the documented representation, never drop actual options.
  const categories = (m.categories as Menu[]).map(c => {
    if (!Array.isArray(c.entities)) throw new Error("invalid_categories");
    return {...c, entities:c.entities.map((e:Menu)=>{
      if (!e || typeof e.id !== "string" || (e.type !== undefined && e.type !== "ITEM")) throw new Error("invalid_entity");
      return {...e,type:"ITEM"};
    })};
  });
  const result = { menus: m.menus, categories, items: m.items, modifier_groups: m.modifier_groups ?? [] };
  return JSON.parse(JSON.stringify(result, (key, value) => {
    if (value === null) return undefined;
    if (key === "translations" && value?.en && Object.keys(value).length===1) return {en_us: value.en};
    return value;
  })) as Menu;
}

export async function publishSandboxMenu(conf: Config, menu: unknown, http: typeof fetch = fetch) {
  if (conf.uberStoreId !== sandboxStore || conf.clientId !== sandboxClient) throw new Error("sandbox_mismatch");
  const desired = sandboxMenuPayload(menu);
  const token = await http("https://sandbox-login.uber.com/oauth/v2/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(2500),
    body: new URLSearchParams({ client_id: conf.clientId, client_secret: conf.clientSecret,
      grant_type: "client_credentials", scope: "eats.store" }),
  });
  if (!token.ok) throw new Error("oauth_failed");
  const bearer = (await token.json()).access_token;
  if (typeof bearer !== "string" || bearer.length < 1 || bearer.length > 4096) throw new Error("invalid_token");
  const headers = { authorization: `Bearer ${bearer}`, "content-type": "application/json" };
  const path = `${host}/v2/eats/stores/${sandboxStore}/menus`;
  const identity = await http(`${host}/v1/eats/stores`, {
    headers, redirect: "error", signal: AbortSignal.timeout(2500),
  });
  if (!identity.ok) throw new Error("identity_failed");
  const data = await identity.json();
  const stores = Array.isArray(data) ? data : data.stores;
  if (!Array.isArray(stores) || !stores.some((store: { id?: string; store_id?: string }) => (store.store_id ?? store.id) === sandboxStore)) throw new Error("sandbox_store_not_listed");
  const upload = await http(path, { method: "PUT", headers, body: JSON.stringify(desired),
    redirect: "error", signal: AbortSignal.timeout(3000) });
  console.info("Uber Sandbox menu PUT", { status: upload.status });
  if (!upload.ok) throw new Error(`upload_http_${upload.status}`);
  const result = await http(path, { headers, redirect: "error", signal: AbortSignal.timeout(3000) });
  console.info("Uber Sandbox menu GET", { status: result.status });
  if (!result.ok) throw new Error(`verify_http_${result.status}`);
  const actual = sandboxMenuPayload(await result.json());
  if (!isDeepStrictEqual(desired, actual)) {
    console.info("Sandbox menu verification differs", { fields: Object.keys(desired).filter(k => !isDeepStrictEqual(desired[k], actual[k])) });
    throw new Error("menu_verification_mismatch");
  }
  return upload.status;
}
