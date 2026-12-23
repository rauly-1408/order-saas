import assert from "node:assert/strict";
import { publishSandboxMenu, sandboxMenuPayload } from "../src/app/lib/uberSandboxMenu.ts";
const cfg={clientId:"5iq9hzcnlqPsmXohah9vnzrrcF8xRE94",clientSecret:"fixture",uberStoreId:"e4aacad4-c83c-4a09-9458-dd0b41527a5b"};
const menu={menus:[{id:"m"}],categories:[{id:"c",entities:[{id:"i",type:"ITEM"}]}],items:[{id:"i",price_info:{price:100}}],modifier_groups:[]};
let calls=[];
function mock({badIdentity=false,badPut=false,badGet=false}={}){return async (url, opts={})=>{
  calls.push([url,opts.method??"GET"]);
  if(url.includes("/token")){assert.equal(opts.body.get("scope"),"eats.store");return Response.json({access_token:"fixture"})}
  if(url.endsWith("/v1/eats/stores")) return Response.json({stores:[{store_id:badIdentity?"wrong":cfg.uberStoreId}]});
  if(opts.method==="PUT"){assert.deepEqual(JSON.parse(opts.body),menu);return new Response(null,{status:badPut?400:204})}
  return Response.json(badGet?{...menu,items:[{id:"i",price_info:{price:99}}]}:menu);
}}
assert.equal(await publishSandboxMenu(cfg,menu,mock()),204);
assert.deepEqual(calls.map(x=>x[1]),["POST","GET","PUT","GET"]);
assert.ok(calls.every(x=>x[0].startsWith("https://sandbox-login.uber.com")||x[0].startsWith("https://test-api.uber.com")));
calls=[];await assert.rejects(publishSandboxMenu({...cfg,uberStoreId:"wrong"},menu,mock()),/sandbox_mismatch/);assert.equal(calls.length,0);
calls=[];await assert.rejects(publishSandboxMenu(cfg,{...menu,items:[]},mock()),/empty_menu/);assert.equal(calls.length,0);
calls=[];await assert.rejects(publishSandboxMenu(cfg,menu,mock({badIdentity:true})),/sandbox_store_not_listed/);assert.equal(calls.length,2);
calls=[];await assert.rejects(publishSandboxMenu(cfg,menu,mock({badPut:true})),/upload_http_400/);assert.equal(calls.length,3);
calls=[];await assert.rejects(publishSandboxMenu(cfg,menu,mock({badGet:true})),/menu_verification_mismatch/);assert.equal(calls.length,4);
assert.deepEqual(sandboxMenuPayload(menu),menu);
console.log("PASS: verified PUT/GET, isolated hosts, wrong-store/empty-menu guards, failed upload, mismatched verification");
