import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { lookupProvider } from '../lib/provider.js';
import info from '../api/info.js';

const token = 'test-secret-123';
const fixture = { ip: '8.8.8.8', as_name: 'Fixture Network', asn: 'AS12345', country: 'Indonesia', country_code: 'ID', private_extra: 'ignored' };
const fetchNever = () => { assert.fail('must not call IPinfo'); };
const json = data => Response.json(data);

test('no public IP skips the external lookup', async () => {
  for (const ip of [null, '127.0.0.1', '192.168.1.1', '2001:db8::1', 'not-an-ip']) {
    assert.equal((await lookupProvider(ip, { token, fetchImpl: fetchNever })).lookupStatus, 'no-public-ip');
  }
});
test('no token uses IPWhois without authorization and returns ASN organization', async () => {
  const out = await lookupProvider('8.8.8.8', {token:' ', fetchImpl: async (url, options) => {
    assert.equal(new URL(url).origin, 'https://ipwho.is');
    assert.equal(new URL(url).pathname, '/8.8.8.8');
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.redirect, 'error');
    return json({ip:'8.8.8.8',success:true,connection:{asn:15169,org:'Fixture Network',isp:'Fixture ISP'},country:'Indonesia',country_code:'ID'});
  }});
  assert.deepEqual(out,{isp:'Fixture Network',asn:'AS15169',country:'Indonesia',countryCode:'ID',lookupStatus:'ok'});
});
test('tokenless lookup rejects mismatched IP, unsuccessful payloads and rate limits', async () => {
  for (const response of [json({ip:'1.1.1.1',success:true,connection:{org:'Wrong'}}),json({ip:'8.8.8.8',success:false,connection:{org:'Wrong'}}),new Response('',{status:429})]) {
    const out=await lookupProvider('8.8.8.8',{token:'',fetchImpl:async()=>response});
    assert.equal(out.lookupStatus,'unavailable'); assert.equal(out.isp,null);
  }
});
test('tokenless IPv6 supports canonical response and ISP fallback', async () => {
  const out=await lookupProvider('2606:4700:0:0:0:0:0:1111',{token:'',fetchImpl:async()=>json({ip:'2606:4700::1111',success:true,connection:{asn:13335,isp:'Fixture ISP'}})});
  assert.equal(out.isp,'Fixture ISP'); assert.equal(out.asn,'AS13335');
});
test('uses fixed HTTPS host, explicit public IP, bearer auth and no redirect', async () => {
  const output = await lookupProvider('8.8.8.8', { token, fetchImpl: async (url, options) => {
    assert.equal(url, 'https://api.ipinfo.io/lite/8.8.8.8');
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    return json(fixture);
  } });
  assert.deepEqual(output, { isp: 'Fixture Network', asn: 'AS12345', country: 'Indonesia', countryCode: 'ID', lookupStatus: 'ok' });
});
test('IPv6 lookup accepts equivalent canonical address', async () => {
  const ip = '2606:4700:0:0:0:0:0:1111';
  const out = await lookupProvider(ip, { token, fetchImpl: async (url) => {
    assert.equal(decodeURIComponent(new URL(url).pathname), `/lite/${ip}`);
    return json({ ...fixture, ip: '2606:4700::1111' });
  } });
  assert.equal(out.lookupStatus, 'ok');
});
test('HTTP failures, malformed JSON, network failures and mismatched IP never expose raw response', async () => {
  const mocks = [async () => new Response(token, {status: 401}), async () => new Response(token, {status: 429}), async () => new Response('<html>'), async () => {throw Error(token);}, async () => json({...fixture, ip: '1.1.1.1'}), async () => json({...fixture, bogon: true})];
  for (const fetchImpl of mocks) {
    const out = await lookupProvider('8.8.8.8', {token, fetchImpl});
    assert.deepEqual(out, {isp:null, asn:null, country:null, countryCode:null, lookupStatus:'unavailable'});
    assert.ok(!JSON.stringify(out).includes(token));
  }
});
test('missing and malformed fields do not become made-up ISP/ASN values', async () => {
  const out = await lookupProvider('8.8.8.8', {token, fetchImpl: async () => json({...fixture, as_name: token, asn: ['AS123'], country: ' ', country_code: 'USA'})});
  assert.deepEqual(out, {isp:null, asn:null, country:null, countryCode:null, lookupStatus:'unavailable'});
});
test('timeout aborts upstream fetch and yields fallback', async () => {
  let aborted = false;
  const out = await lookupProvider('8.8.8.8', {token, timeoutMs: 15, fetchImpl: async (_, {signal}) => new Promise((resolve,reject) => signal.addEventListener('abort', () => {aborted=true; reject(signal.reason);}, {once:true}))});
  assert.equal(aborted,true);
  assert.equal(out.lookupStatus,'unavailable');
});
test('timeout also covers reading upstream JSON', async () => {
  let aborted = false;
  const out = await lookupProvider('8.8.8.8', {token, timeoutMs: 15, fetchImpl: async (_, {signal}) => ({ok:true, json: () => new Promise((resolve,reject) => signal.addEventListener('abort', () => {aborted=true; reject(signal.reason);}, {once:true}))})});
  assert.equal(aborted,true);
  assert.equal(out.lookupStatus,'unavailable');
});
test('caller cancellation propagates to provider request', async () => {
  const controller = new AbortController();
  let aborted=false;
  const pending = lookupProvider('8.8.8.8', {token, signal:controller.signal, fetchImpl: async (_, {signal}) => new Promise((resolve,reject) => signal.addEventListener('abort', () => {aborted=true; reject(signal.reason);},{once:true}))});
  controller.abort();
  assert.equal((await pending).lookupStatus,'unavailable');
  assert.equal(aborted,true);
});
test('info route in simulated Vercel uses trusted header, ignores query IP and returns safe fields with no-store', async t => {
  const saved = Object.fromEntries(['VERCEL','VERCEL_REGION','IPINFO_TOKEN'].map(k=>[k,process.env[k]]));
  Object.assign(process.env,{VERCEL:'1',VERCEL_REGION:'sin1',IPINFO_TOKEN:token});
  t.after(()=>{ for (const [k,v] of Object.entries(saved)) { if(v===undefined) delete process.env[k]; else process.env[k]=v; } });
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis,'fetch',async (url, options)=>{
    assert.equal(url,'https://api.ipinfo.io/lite/8.8.8.8');
    return json(fixture);
  });
  const server=createServer(info);
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));});
  const res=await actualFetch(`http://127.0.0.1:${server.address().port}/api/info?ip=1.1.1.1`,{headers:{'x-vercel-forwarded-for':'8.8.8.8','x-forwarded-for':'1.1.1.1','x-vercel-ip-city':'Bekasi','x-vercel-ip-country':'ID','x-vercel-ip-country-region':'JB'}});
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const body=await res.text();
  const data=JSON.parse(body);
  assert.deepEqual(data.client,{ip:'8.8.8.8',isp:'Fixture Network',asn:'AS12345',country:'Indonesia',countryCode:'ID',lookupStatus:'ok',location:{city:'Bekasi',region:'JB',countryCode:'ID',source:'vercel-ip'}});
  assert.ok(!body.includes(token));
  assert.equal(data.server.region,'sin1');
});
