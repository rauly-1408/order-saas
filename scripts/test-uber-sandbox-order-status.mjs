import assert from 'node:assert/strict'; import {syncSandboxOrder, localFromUber} from '../src/app/lib/uberSandboxOrderStatus.ts';
const id='b3293885-ffcd-457c-a6fd-432e024676a7', config={clientId:'fixture',clientSecret:'fixture',uberStoreId:'store'};
const order=(current_state, more={})=>({id,brand:'UBER_EATS',store:{id:'store'},current_state,...more});
const token=()=>Response.json({access_token:'fixture'}), empty=(s=200)=>new Response(null,{status:s});
async function run(current,desired,rs,expected,paths){let calls=[];const http=async(url,opt)=>{calls.push([url,opt]);assert.ok(rs.length);return rs.shift()};let r=await syncSandboxOrder(config,id,current,desired,http);assert.equal(r.status,expected);assert.deepEqual(calls.map(x=>new URL(x[0]).pathname),paths);assert.equal(rs.length,0);return {r,calls}}
const t='/oauth/v2/token',d='/v2/eats/order/'+id, l='/v1/eats/stores/store/canceled-orders',p='/v1/delivery/order/'+id;
await run('CREATED','PREPARING',[token(),Response.json(order('CREATED')),empty(204)],'PREPARING',[t,d,'/v1/eats/orders/'+id+'/accept_pos_order']);
await run('ACCEPTED','PREPARING',[token(),Response.json(order('ACCEPTED'))],'PREPARING',[t,d]);
await run('PREPARING','READY',[token(),Response.json(order('ACCEPTED')),empty()],'READY',[t,d,p+'/ready']);
let cancelled=await run('READY','CANCELLED',[token(),Response.json(order('ACCEPTED')),empty()],'CANCELLED',[t,d,p+'/cancel']);assert.equal(JSON.parse(cancelled.calls[2][1].body).cancellation_reason.type,'OTHER');
let deny=await run('CREATED','CANCELLED',[token(),Response.json(order('CREATED')),empty()],'CREATED',[t,d,p+'/deny']);assert.ok(deny.r.message);assert.equal(JSON.parse(deny.calls[2][1].body).deny_reason.type,'OTHER');
await run('CREATED','UBER_SYNC',[token(),empty(404),Response.json({orders:[{id,current_state:'CANCELED'}]})],'CANCELLED',[t,d,l]);
await run('CREATED','UBER_SYNC',[token(),Response.json(order('DENIED',{placed_at:'2026-01-01T10:00:00Z'}))],'CANCELLED',[t,d]);
await run('READY','UBER_SYNC',[token(),Response.json(order('ACCEPTED'))],'READY',[t,d]);
await run('READY','UBER_SYNC',[token(),Response.json(order('ACCEPTED',{deliveries:[{current_state:'EN_ROUTE_TO_DROPOFF'}]}))],'DELIVERING',[t,d]);
await run('DELIVERING','UBER_SYNC',[token(),Response.json(order('FINISHED'))],'DELIVERED',[t,d]);
assert.equal(localFromUber({current_state:'DENIED',placed_at:'2026-01-01T10:00:00Z'},'CREATED',Date.parse('2026-01-01T10:05:00Z')).status,'CREATED');
for(const [responses,desired] of [[[token(),Response.json(order('CREATED',{store:{id:'other'}}))],'PREPARING'],[[token(),empty(404),Response.json({orders:[{id:'wrong',current_state:'CANCELED'}]})],'UBER_SYNC'],[[token(),Response.json(order('CREATED')),empty(403)],'PREPARING']]){let count=0;await assert.rejects(syncSandboxOrder(config,id,'CREATED',desired,async()=>responses[count++]));assert.equal(count,responses.length)}
console.log('14 scenarios passed: acceptance, ready, cancellation, denial window, reconciliation, delivery, no regression, wrong store, 404 without proof, API failure. No live calls.');

import { receiveUberSandbox } from '../src/app/lib/uberSandboxMarketplace.ts';
import { createHmac } from 'node:crypto';
const cfg={...config,internalStoreId:'norapp-uber-sandbox-store',signingKey:'fixture-only',internalToken:'fixture-token'};
let syncs=0; const types=[];
const deps={fetch:()=>{throw Error('not called')},isSandboxStore:async(store)=>store===cfg.internalStoreId,ingest:()=>{throw Error('not called')},syncExistingOrder:async(oid,type)=>{assert.equal(oid,id);types.push(type);syncs++;return "updated"},log:()=>{}};
async function webhook(meta,signature=true,type='orders.cancel'){const ev={event_type:type,event_id:'cancel-fixture',meta};const body=JSON.stringify(ev);return receiveUberSandbox(new Request('https://sandbox.invalid/hook',{method:'POST',headers:{'x-uber-signature':signature?createHmac('sha256',cfg.signingKey).update(body).digest('hex'):'0'.repeat(64)},body}),cfg,deps)}
assert.equal((await webhook({user_id:'store',resource_id:id})).status,200);
assert.equal((await webhook({resource_id:id})).status,200);
assert.equal((await webhook({user_id:'other',resource_id:id})).status,403);
assert.equal((await webhook({user_id:'store',resource_id:id},false)).status,401);
assert.equal((await webhook({user_id:'store',resource_id:id},true,'orders.failure')).status,200);
assert.equal(syncs,3); assert.deepEqual(types,['orders.cancel','orders.cancel','orders.failure']); console.log('5 signed webhook assertions passed; explicit wrong store and invalid signature blocked.');
