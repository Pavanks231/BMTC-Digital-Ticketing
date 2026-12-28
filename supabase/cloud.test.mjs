import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../frontend/functions/api/[[path]].js';
import { handle } from './functions/bmtc/handler.mjs';

const env = { BMTC_EDGE_SECRET: 'test-only' };
const url = 'https://demo.example/api/health';
test('proxy to health handler', async t => {
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(options.headers.has('authorization'), false);
    return handle(new Request(target, options), env.BMTC_EDGE_SECRET, async () => []);
  });
  const response = await onRequest({ request: new Request(url,{headers:{authorization:'unused'}}), env });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).database, 'connected');
});
test('deny direct requests and missing configuration', async () => {
  assert.equal((await handle(new Request(url), 'test-only')).status,401);
  assert.equal((await onRequest({request:new Request(url),env:{}})).status,503);
});
test('reject writes from other origins or without origin', async () => {
  for (const headers of [{}, {origin:'https://other.example'}]) {
    assert.equal((await onRequest({request:new Request(url,{method:'POST',headers}),env})).status,403);
  }
});
test('database failures are unavailable', async () => {
  const req = new Request(url,{headers:{'x-bmtc-proxy':'test-only'}});
  assert.equal((await handle(req,'test-only',async()=>{throw Error()})).status,503);
});
const read = (path,unsafe) => handle(new Request('https://demo.example/bmtc/api/transit/'+path,
  {headers:{'x-bmtc-proxy':'test-only'}}),'test-only',{unsafe});
test('route search groups directions and binds search inputs', async () => {
  const result = await read('routes?q=1000',async (_,values)=>{
    assert.deepEqual(values,['1000','%1000%']);
    return ['Inbound','Outbound'].map(name=>({route_code:'1000',route_direction_id:1,direction_name:name}));
  });
  const data = await result.json();
  assert.equal(data.total,1);
  assert.equal(data.routes[0].directions.length,2);
});
test('invalid search and direction fail before querying',async()=>{
  for(const path of ['routes?q=a&q=b','routes/1000/directions/invalid'])
    assert.equal((await read(path)).status,400);
});
test('bus QR stays tied to registration',async()=>{
  const result = await read('buses',async()=>[{bus_id:1,registration_number:'KA-01-F-0001'}]);
  assert.equal((await result.json()).buses[0].staticQrValue,'bmtc://bus/KA-01-F-0001');
});
test('direction returns ordered stop details',async()=>{
  const rows = [[{route_direction_id:1,direction_name:'Outbound'}],[{sequence_number:1,stop_name:'Start',distance_from_previous_km:null}]];
  const result = await read('routes/1000/directions/outbound',async()=>rows.shift());
  assert.equal((await result.json()).route.stops[0].name,'Start');
});

test('Pages relays session cookies and drops upstream gateway cookies', async t => {
  const headers = new Headers();
  headers.append('set-cookie', 'bmtc_session=demo; Secure; HttpOnly; Path=/api');
  headers.append('set-cookie', '__cf_bm=example; Domain=supabase.co');
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response(null, { headers }));
  const request = new Request(url, { headers: { cookie: 'CF_Authorization=private; bmtc_session=demo' } });
  const response = await onRequest({ request, env });
  assert.equal(upstream.mock.calls[0].arguments[1].headers.get('cookie'), 'bmtc_session=demo');
  assert.deepEqual(response.headers.getSetCookie(), ['bmtc_session=demo; Secure; HttpOnly; Path=/api']);
});
