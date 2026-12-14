import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionPresentation } from '../public/js/connection-presentation.js';
const server = { platform: 'vercel', name: 'Vercel Functions', region: 'sin1' };
test('IP-only when token absent, without hiding available public IP or server', () => {
  assert.deepEqual(connectionPresentation({server, client: {ip:'8.8.8.8',lookupStatus:'not-configured'}}), {hasProvider:false,provider:'',providerMeta:'',ip:'8.8.8.8',server:'Vercel Functions · sin1'});
});
test('failed lookup hides optional provider and retains IPv6', () => {
  const result=connectionPresentation({server,client:{ip:'2606:4700:4700::1111',lookupStatus:'unavailable'}});
  assert.equal(result.hasProvider,false); assert.equal(result.ip,'2606:4700:4700::1111');
});
test('successful optional provider retains organization and ASN', () => {
  const result=connectionPresentation({server,client:{ip:'8.8.8.8',isp:'Fixture Network',asn:'AS123',country:'Indonesia',lookupStatus:'ok'}});
  assert.equal(result.hasProvider,true); assert.equal(result.provider,'Fixture Network'); assert.equal(result.providerMeta,'AS123 · Indonesia');
});
test('missing IP and local server remain honest', () => {
  const result=connectionPresentation({server:{platform:'local'},client:{lookupStatus:'no-public-ip'}});
  assert.equal(result.hasProvider,false); assert.equal(result.ip,'Tidak terdeteksi'); assert.equal(result.server,'Server lokal · development');
});
