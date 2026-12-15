import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { detectNetwork, estimateProviderCategory, networkPresentation, networkLabel, sanitizeNetwork, resolveNetworkAtStart, loadNetworkPreference, saveNetworkPreference, NETWORK_PREFERENCE_KEY } from '../public/js/network-context.js';
import { saveResult, loadHistory, formatDiagnosticsJSON } from '../public/js/results.js';
const client = (isp, lookupStatus = 'ok') => ({ isp, lookupStatus, asn:'AS12345', ip:'8.8.8.8' });
const result = { id:'hybrid', timestamp:'2026-12-15T00:00:00Z', download:100, upload:10, ping:30, jitter:5 };
const store = () => {const data=new Map();return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};};
test('manual overrides direct browser detection and provider estimate', () => {
  assert.deepEqual(detectNetwork('ethernet',{connection:{type:'wifi'}},client('Biznet')), {type:'ethernet',source:'manual'});
  assert.deepEqual(detectNetwork('auto',{connection:{type:'cellular'}},client('Biznet')), {type:'cellular',source:'browser'});
});
test('provider category is explicitly estimated, never a physical interface', () => {
  for (const [name, category] of [['PT Telekomunikasi Selular','mixed'],['Telkomsel','mixed'],['Indosat','mixed'],['Biznet Networks','broadband'],['Example Mobile Network','mobile'],['Example Fiber','broadband']]) {
    const value=detectNetwork('auto',{},client(name));
    assert.deepEqual(value,{type:'unknown',source:'provider',category});
    assert.match(networkLabel(value),/estimasi provider/);
    assert.equal(networkPresentation(value).hint,'Perkiraan dari provider');
  }
});
test('unknown provider, VPN, failed lookup and effectiveType cannot imply interface', () => {
  for (const source of [client('Cloudflare WARP'),client('Example Mobile VPN'),client('Unknown network'),client('Biznet','unavailable'),{lookupStatus:'ok',asn:'AS12345'},null]) {
    assert.equal(estimateProviderCategory(source),null);
    assert.deepEqual(detectNetwork('auto',{connection:{effectiveType:'4g'},userAgent:'iPhone'},source),{type:'unknown',source:'unknown'});
  }
  assert.equal(networkPresentation(null).hint,'Pilih jenis koneksi');
});
test('fresh initialization resolves estimates again and never reuses stale lookup', () => {
  const prior=detectNetwork('auto',{},client('Biznet'));
  assert.deepEqual(resolveNetworkAtStart(prior,client('Example Mobile')), {type:'unknown',source:'provider',category:'mobile'});
  assert.deepEqual(resolveNetworkAtStart(prior,null),{type:'unknown',source:'unknown'});
  for (const source of ['browser','manual']) assert.deepEqual(resolveNetworkAtStart({type:'wifi',source},client('Example Mobile')), {type:'wifi',source});
});
test('preferences survive reload and returning to auto; storage errors fail safely', () => {
  const storage=store();assert.equal(loadNetworkPreference(storage),'auto');
  for(const type of ['wifi','ethernet','cellular','auto']) {assert.equal(saveNetworkPreference(type,storage),true);assert.equal(loadNetworkPreference(storage),type);}
  storage.setItem(NETWORK_PREFERENCE_KEY,'4g'); assert.equal(loadNetworkPreference(storage),'auto');
  const denied={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
  assert.equal(loadNetworkPreference(denied),'auto');assert.equal(saveNetworkPreference('wifi',denied),false);
});
test('history stores estimated category without IP and override does not rewrite prior result', () => {
  const storage=store();const network={...detectNetwork('auto',{},client('Biznet')),ip:'8.8.8.8'};
  assert.equal(saveResult({...result,network},storage).warning,null);
  saveNetworkPreference('wifi',storage);
  assert.deepEqual(loadHistory(storage).items[0].network,{type:'unknown',source:'provider',category:'broadband'});
  assert.doesNotMatch(formatDiagnosticsJSON({...result,network}),/8\.8\.8\.8/);
  assert.deepEqual(sanitizeNetwork({type:'wifi',source:'provider',category:'mobile'}),{type:'unknown',source:'unknown'});
  assert.deepEqual(sanitizeNetwork({type:'unknown',source:'provider',category:'fake'}),{type:'unknown',source:'unknown'});
});
test('network edit control is accessible, initially collapsed and linked to choice field',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(html,/id="network-edit"[^>]*aria-expanded="false"[^>]*aria-controls="network-select"/);
  assert.match(html,/id="network-select"[^>]*\bhidden>/);
  assert.match(html,/option value="auto"/);
});
