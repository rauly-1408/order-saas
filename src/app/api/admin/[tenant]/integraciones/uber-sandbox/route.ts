import { createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { readUberSandboxConfig } from "@/app/lib/uberSandboxConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const origin = "https://order-saas-git-uber-sandbox-norapp-orders-rauly-1408s-projects.vercel.app";
const route = "/api/admin/norapp-sandbox/integraciones/uber-sandbox";
const callback = origin + route;
const settings = "/admin/norapp-sandbox/configuracion/integraciones";
const cookieName = "__Secure-norapp-uber-sandbox";
type Config = NonNullable<ReturnType<typeof readUberSandboxConfig>>;
type Session = { state: string; exp: number; tenantId: string; userToken?: string; csrf?: string };
type Dict = Record<string, unknown>;
function obj(value: unknown): Dict {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_response");
  return value as Dict;
}
const headers = { "cache-control": "private, no-store", "content-type": "text/html; charset=utf-8",
  "referrer-policy": "same-origin", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" };
function page(title: string, content: string, status = 200) {
  return new NextResponse(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NORAPP · Uber Eats</title><style>body{font:16px system-ui;margin:0;background:#f4f4f4;color:#17231b}header{font-weight:800;font-size:22px;padding:24px 6%;background:white}main{max-width:680px;margin:40px auto;padding:24px}section{border-radius:24px;background:white;padding:28px}h1{font-size:30px;margin:0 0 16px}p{line-height:1.55}.badge{display:inline-block;background:#e6f4ea;padding:8px 14px;border-radius:20px;font-weight:700;color:#17633b}button,a.action{display:inline-block;background:#17231b;color:white;border:0;border-radius:24px;padding:14px 22px;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}form{margin-top:20px}.secondary{background:#eee;color:#17231b}small{color:#58635a}a{color:#17231b}hr{border:0;border-top:1px solid #eee;margin:24px 0}</style><header>NORAPP <span style="font-size:13px;font-weight:500;color:#58635a">· Entorno de pruebas</span></header><main><section><h1>${title}</h1>${content}<hr><a href="${settings}">Volver a Integraciones</a></section></main></html>`, {status, headers});
}
function encrypt(session: Session, config: Config) {
  const key = createHash("sha256").update("norapp-uber-oauth:" + config.internalToken).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encoded = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encoded]).toString("base64url");
}
function decrypt(req: NextRequest, config: Config, tenantId: string): Session | null {
  try {
    const key = createHash("sha256").update("norapp-uber-oauth:" + config.internalToken).digest();
    const raw = Buffer.from(req.cookies.get(cookieName)?.value ?? "", "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0,12));
    decipher.setAuthTag(raw.subarray(12,28));
    const s = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)),decipher.final()]).toString()) as Session;
    return s.tenantId === tenantId && s.exp > Date.now() ? s : null;
  } catch { return null; }
}
function setSession(response: NextResponse, session: Session, config: Config) {
  response.cookies.set(cookieName, encrypt(session, config), { httpOnly: true, secure: true, sameSite: "lax", path: route, maxAge: 900 });
  response.headers.set("cache-control", "no-store");
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}
function equal(a: unknown, b: unknown) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length && timingSafeEqual(x,y);
}
async function context(req: NextRequest) {
  const config = readUberSandboxConfig();
  if (!config || new URL(req.url).origin !== origin || new URL(req.url).pathname !== route) return null;
  const tenant = await prisma.tenant.findUnique({ where: { slug: "norapp-sandbox" }, select: { id: true } });
  if (!tenant || await denyUnlessTenantAdmin(req,tenant.id) || !await prisma.store.findFirst({
    where: { id:config.internalStoreId, tenantId:tenant.id, active:true },select:{id:true}
  })) return null;
  return {config,tenantId:tenant.id};
}
async function token(config: Config, args: Record<string,string>) {
  const r = await fetch("https://sandbox-login.uber.com/oauth/v2/token",{method:"POST",redirect:"error",signal:AbortSignal.timeout(3500),
    body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,...args})});
  if (!r.ok) throw new Error("oauth_failed");
  const t = obj(await r.json());
  if (typeof t.access_token !== "string" || !t.access_token || t.access_token.length>2500) throw new Error("token_invalid");
  if (args.grant_type === "authorization_code" && !String(t.scope ?? "").split(" ").includes("eats.pos_provisioning")) throw new Error("scope_missing");
  return t.access_token;
}
function call(path: string, auth: string, method="GET", body?:Dict) {
  return fetch("https://test-api.uber.com"+path,{method,redirect:"error",signal:AbortSignal.timeout(3500),headers:{authorization:`Bearer ${auth}`,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
}
async function verifyMerchant(s: Session, config:Config) {
  if(!s.userToken) throw new Error("missing_merchant");
  const r=await call("/v1/eats/stores",s.userToken);
  if(!r.ok) throw new Error("merchant_list_failed");
  const data=await r.json();
  const stores=Array.isArray(data)?data:obj(data).stores;
  if(!Array.isArray(stores)||!stores.some(x=>{const v=obj(x);return (v.store_id??v.id)===config.uberStoreId}))throw new Error("sandbox_not_listed");
  return s.userToken;
}
function linked(data:Dict,conf:Config) {
  return data.store_id===conf.uberStoreId && data.order_manager_client_id===conf.clientId && data.integration_enabled===true;
}
function relinkBody(data:Dict,config:Config):Dict{
  if(!linked(data,config))throw new Error("unexpected_connection");
  const body:Dict={};
  for(const k of ["allowed_customer_requests","integrator_brand_id","merchant_store_id","require_manual_acceptance","store_configuration_data"]) {
    if(data[k]!==undefined&&data[k]!==null)body[k]=data[k];
  }
  return {...body,integrator_store_id:config.internalStoreId,is_order_manager:true,webhooks_config:{
    order_release_webhooks:{is_enabled:true},schedule_order_webhooks:{is_enabled:true},
    delivery_status_webhooks:{is_enabled:true},webhooks_version:"0.1"
  }};
}
function form(s:Session,action:string,caption:string,secondary=false){
  return `<form method="post" action="${route}"><input type="hidden" name="csrf" value="${s.csrf}"><input type="hidden" name="action" value="${action}"><button ${secondary?'class="secondary"':''}>${caption}</button></form>`;
}
async function current(config:Config){
  const app = await token(config,{grant_type:"client_credentials",scope:"eats.store"});
  const r=await call(`/v1/eats/stores/${config.uberStoreId}/pos_data`,app);
  return {r, data:r.ok?obj(await r.json()):null};
}
export async function GET(req:NextRequest){
  const c=await context(req);if(!c)return new Response(null,{status:404});
  const {config,tenantId}=c;
  const step=req.nextUrl.searchParams.get("step");
  try{
    if(req.nextUrl.searchParams.has("code") || req.nextUrl.searchParams.has("error")){
      const s=decrypt(req,config,tenantId),code=req.nextUrl.searchParams.get("code");
      if(!s||!equal(s.state,req.nextUrl.searchParams.get("state"))||!code) return page("Autorización incompleta","<p>Vuelve a iniciar la conexión.</p>",400);
      const userToken=await token(config,{grant_type:"authorization_code",redirect_uri:callback,code});
      await verifyMerchant({...s,userToken},config);
      const next={state:randomBytes(32).toString("hex"),exp:Date.now()+900000,tenantId,userToken,csrf:randomBytes(24).toString("hex")};
      return setSession(NextResponse.redirect(origin+route+"?step=stores",303),next,config);
    }
    if(step==="stores"){
      const s=decrypt(req,config,tenantId);if(!s?.userToken||!s.csrf)return page("Sesión caducada",`<a class="action" href="${route}">Conectar con Uber</a>`,401);
      await verifyMerchant(s,config);
      const pos=await current(config);
      const active=!!pos.data&&linked(pos.data,config);
      return page("Selecciona tu restaurante",`<p>Cuenta de Uber autorizada para NORAPP.</p><h2>NORAPP Sandbox Restaurant</h2><p><small>Local de prueba · no se modifica ningún restaurante real.</small></p>${active?'<p class="badge">Activo</p>':''}${form(s,"activate",active?"Comprobar conexión":"Conectar restaurante")}${active?'<hr><p><small>Preparación de una nueva grabación de Sandbox. Se guarda la configuración actual antes de desconectar.</small></p>'+form(s,"unlink","Preparar nueva conexión",true):''}`);
    }
    const s:Session={state:randomBytes(32).toString("hex"),exp:Date.now()+600000,tenantId};
    const url=new URL("https://sandbox-login.uber.com/oauth/v2/authorize");
    url.search=new URLSearchParams({client_id:config.clientId,response_type:"code",redirect_uri:callback,
      scope:"eats.pos_provisioning",state:s.state,prompt:"consent"}).toString();
    return setSession(NextResponse.redirect(url,303),s,config);
  }catch{ return page("No se pudo completar la conexión","<p>La verificación no finalizó. No se ha modificado la tienda real.</p>",502); }
}
export async function POST(req:NextRequest){
  const c=await context(req);if(!c)return new Response(null,{status:404});
  const {config,tenantId}=c;
  const source=req.headers.get("origin");
  if(source!==origin && !((source===null||source==="null") && req.headers.get("sec-fetch-site")==="same-origin"))return page("Origen no válido","<p>Abre la conexión desde NORAPP.</p>",403);
  const s=decrypt(req,config,tenantId),f=await req.formData();
  if(!s?.userToken||!s.csrf||!equal(f.get("csrf"),s.csrf))return page("Sesión caducada","<p>Vuelve a iniciar la conexión.</p>",401);
  const path=`/v1/eats/stores/${config.uberStoreId}/pos_data`;
  try{
    const auth=await verifyMerchant(s,config);
    const pos=await current(config);
    if(f.get("action")==="unlink"){
      if(!pos.data||!linked(pos.data,config))return page("No se ha desconectado","<p>No se pudo confirmar la integración actual.</p>",409);
      const activeOrders=await prisma.order.count({where:{storeId:config.internalStoreId,tenantId,source:"UBER_EATS",status:{in:["CREATED","ACCEPTED","PREPARING","READY","DELIVERING"]}}});
      if(activeOrders) return page("Hay pedidos de prueba pendientes","<p>Ciérralos antes de desconectar.</p>",409);
      const body=relinkBody(pos.data,config),json=JSON.stringify(body);
      await prisma.$executeRaw`INSERT INTO "UberSandboxBackup" ("resource","uberStoreId","payload") VALUES ('pos-relink-current',${config.uberStoreId},${json}::jsonb) ON CONFLICT ("resource","uberStoreId") DO UPDATE SET "payload"=EXCLUDED."payload"`;
      const r=await call(path,auth,"DELETE");
      if(!r.ok)return page("No se ha desconectado","<p>Uber no confirmó la desconexión.</p>",502);
      const after=await current(config);
      if(after.r.status!==404 && !(after.data?.store_id===config.uberStoreId && after.data.integration_enabled===false))return page("Desconexión pendiente de confirmar",`<p>Uber recibió la solicitud. La configuración de recuperación está guardada. Comprueba el estado antes de continuar.</p>${form(s,"activate","Comprobar conexión")}`,409);
      return page("Tienda de prueba desconectada",`<p>La configuración de recuperación está guardada. Puedes volver a conectar inmediatamente.</p>${form(s,"activate","Recuperar conexión")}<p><a href="${settings}">Volver al inicio para grabar</a></p>`);
    }
    if(f.get("action")!=="activate")return new Response(null,{status:400});
    if(!pos.data||!linked(pos.data,config)){
      if(pos.r.status!==404 && !(pos.data?.store_id===config.uberStoreId && pos.data.integration_enabled===false && (!pos.data.order_manager_client_id || pos.data.order_manager_client_id===config.clientId))) return page("Conexión incompatible","<p>No se modifica una integración no reconocida.</p>",409);
      const [saved]=await prisma.$queryRaw<{payload:Dict}[]>`SELECT payload FROM "UberSandboxBackup" WHERE "resource"='pos-relink-current' AND "uberStoreId"=${config.uberStoreId}`;
      if(!saved||saved.payload.integrator_store_id!==config.internalStoreId) return page("Falta configuración de recuperación","<p>No se envió ninguna modificación.</p>",409);
      const r=await call(path,auth,"POST",saved.payload);
      if(!r.ok)return page("Conexión pendiente","<p>Uber no confirmó la activación.</p>",502);
    }
    const confirmed=await current(config);
    if(!confirmed.data||!linked(confirmed.data,config))return page("Conexión pendiente","<p>La activación aún no se ha verificado.</p>",502);
    return page("Uber Eats conectado",'<p class="badge">Activo</p><h2>NORAPP Sandbox Restaurant</h2><p>La conexión del restaurante de prueba se ha confirmado directamente con Uber.</p>');
  }catch{ return page("Comprobación pendiente","<p>No se pudo confirmar el resultado. Revisa antes de repetir.</p>",502); }
}
