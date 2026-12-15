import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { detectNetwork, networkLabel, sanitizeNetwork, providerSnapshot, providerLabel } from '../public/js/network-context.js';
import { qualityScores, renderQuality, QUALITY_RULES } from '../public/js/quality.js';
import { validateResult, saveResult, loadHistory, formatResultText, formatDiagnosticsJSON } from '../public/js/results.js';
const result = { id: 'fixture', timestamp: '2026-01-01T00:00:00Z', download: 100, upload: 10, ping: 30, jitter: 5 };
test('quality starts unknown and rejects incomplete/invalid measurements', () => {
  for (const invalid of [null, {}, { ...result, jitter: NaN }, { ...result, upload: -1 }]) assert.equal(qualityScores(invalid), null);
});
test('quality reaches five only when relevant criteria pass; streaming ignores upload and latency', () => {
  assert.deepEqual(qualityScores(result), { browsing: 5, gaming: 5, streaming: 5, videoCall: 5 });
  assert.deepEqual(qualityScores({ ...result, ping: 300, upload: 0.5, jitter: 50 }), { browsing: 2, gaming: 1, streaming: 5, videoCall: 1 });
  assert.deepEqual(qualityScores({ ...result, download: 0, upload: 0 }), { browsing: 0, gaming: 0, streaming: 0, videoCall: 0 });
});
test('quality thresholds inclusive and monotonic at every tier', () => {
  for (const [name, tiers] of Object.entries(QUALITY_RULES)) for (const [i,[download,upload,ping,jitter]] of tiers.entries()) {
    assert.equal(qualityScores({ download, upload: upload ?? 0, ping: ping ?? 9999, jitter: jitter ?? 9999 })[name], i+1);
  }
});
test('renders filled dots from result only and clears them before next test', () => {
  const items = Object.keys(QUALITY_RULES).map(key => {
    const text = {}, dots = Array.from({length:5}, () => ({filled:false, classList:{toggle(_,v){this.owner.filled=v;}}}));
    for (const dot of dots) dot.classList.owner=dot;
    const group = {setAttribute(k,v){this[k]=v;}};
    return {dataset:{quality:key},text,dots,group,querySelector: s => s==='.quality-rating'?text:group,querySelectorAll:()=>dots};
  });
  const root = {querySelectorAll:()=>items};
  renderQuality(root,result); assert.ok(items.every(i=>i.dots.every(d=>d.filled)));
  renderQuality(root,null); assert.ok(items.every(i=>i.text.textContent==='Belum diuji' && i.dots.every(d=>!d.filled)));
});
test('uses physical network type only, not effectiveType or mobile user agent', () => {
  for (const type of ['wifi','ethernet','cellular']) assert.deepEqual(detectNetwork('auto',{connection:{type}}),{type,source:'browser'});
  for (const nav of [{},{connection:{effectiveType:'4g'}},{connection:{type:'other'}},{userAgent:'iPhone'}]) assert.deepEqual(detectNetwork('auto',nav),{type:'unknown',source:'unknown'});
});
test('manual network overrides browser and invalid values cannot be saved as known', () => {
  assert.deepEqual(detectNetwork('cellular',{connection:{type:'wifi'}}),{type:'cellular',source:'manual'});
  assert.match(networkLabel({type:'ethernet',source:'manual'}),/LAN.*manual/);
  assert.deepEqual(sanitizeNetwork({type:'wifi',source:'guess'}),{type:'unknown',source:'unknown'});
});
test('provider snapshot requires successful lookup and excludes public IP', () => {
  assert.deepEqual(providerSnapshot({lookupStatus:'ok',isp:'Test Provider',asn:'AS123',ip:'1.1.1.1'}),{name:'Test Provider',asn:'AS123'});
  assert.equal(providerLabel(providerSnapshot({lookupStatus:'unavailable',isp:'Old Provider'})),'Tidak terdeteksi');
});
test('legacy results stay readable without inventing historical network/provider', () => {
  const clean = validateResult(result); assert.equal(clean.network,undefined); assert.equal(clean.provider,undefined);
  assert.match(formatResultText(clean),/Jenis koneksi saat mulai: Tidak tercatat/);
});
test('history and diagnostic JSON preserve allowlisted provider and type without IP or arbitrary fields', () => {
  const enriched = {...result,network:{type:'wifi',source:'browser',ip:'1.1.1.1'},provider:{name:'Test Provider',asn:'AS123',ip:'8.8.8.8'},client:{ip:'1.1.1.1'}};
  const map=new Map(); const storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
  const saved=saveResult(enriched,storage); assert.equal(saved.warning,null);
  const [clean]=loadHistory(storage).items;
  assert.deepEqual(clean.network,{type:'wifi',source:'browser'}); assert.deepEqual(clean.provider,{name:'Test Provider',asn:'AS123'});
  assert.doesNotMatch(formatDiagnosticsJSON(enriched),/1\.1\.1\.1|8\.8\.8\.8/);
  assert.match(formatResultText(clean),/Wi-Fi · otomatis/); assert.match(formatResultText(clean),/Test Provider · AS123/);
});
test('index, results, about are distinct documents with correct modules and links', async () => {
  const [index,history,about] = await Promise.all(['index','results','about'].map(p=>readFile(new URL(`../public/${p}.html`,import.meta.url),'utf8')));
  assert.match(index,/id="connection-quality"/); assert.match(index,/id="network-select"/); assert.doesNotMatch(index,/id="history-body"|id="about-title"/);
  assert.match(history,/\/js\/history-page\.js/); assert.match(history,/Jenis koneksi<\/th><th scope="col">Provider jaringan/); assert.doesNotMatch(history,/id="start-test"/);
  assert.match(about,/id="quality-method"/); assert.doesNotMatch(about,/id="start-test"|id="history-body"/);
  for (const page of [index,history,about]) { assert.match(page,/href="\/results\.html"/); assert.match(page,/href="\/about\.html"/); }
});
