import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { locationSnapshot, locationLabel, sanitizeLocation } from '../public/js/location-context.js';
import { saveResult, loadHistory, clearHistory, formatPublicResultText, formatDiagnosticsJSON, HISTORY_KEY } from '../public/js/results.js';
import { saveVideoResult, loadVideoHistory, clearVideoHistory, validateVideoResult, formatVideoResultText, VIDEO_HISTORY_KEY, MAX_VIDEO_HISTORY } from '../public/js/video-history.js';
import { LEVELS } from '../public/js/video-test.js';
class Storage {
  values = new Map();
  getItem(k) { return this.values.get(k) ?? null; }
  setItem(k,v) { this.values.set(k,String(v)); }
  removeItem(k) { this.values.delete(k); }
}
const client = {ip:'8.8.8.8', country:'Indonesia', location:{source:'vercel-ip', city:'Bekasi', region:'JB', countryCode:'ID', latitude:1, longitude:2, ip:'8.8.8.8'}};
const location = locationSnapshot(client);
const speed = {id:'speed',timestamp:'2026-12-15T00:00:00.000Z', download:20, upload:10, ping:20, jitter:2};
const sample = (resolution, extra={}) => ({resolution,height:resolution,startupMs:850,bufferMs:0,bufferCount:0,completed:true,reason:'completed',...extra});
const video = (n=0, results=LEVELS.map(level=>sample(level))) => ({id:`video-${n}`,timestamp:new Date(Date.UTC(2026,0,1,0,n)).toISOString(),results, location, provider:{name:'Fixture ISP',asn:'AS123',ip:client.ip},network:{type:'wifi',source:'manual'},ip:client.ip});
test('location snapshots retain locality only; country fallback and missing metadata remain distinct',()=>{
  assert.deepEqual(location,{city:'Bekasi',region:'JB',countryCode:'ID',country:'Indonesia',source:'vercel-ip'});
  assert.equal(locationLabel(location),'Bekasi, Indonesia');
  assert.equal(locationLabel(locationSnapshot({ip:client.ip,country:'Indonesia'})),'Indonesia');
  assert.equal(locationSnapshot({country:'Indonesia'}),null);
  assert.equal(sanitizeLocation({city:'8.8.8.8',source:'vercel-ip'}),null);
  assert.equal(sanitizeLocation({city:'2001:db8::a',source:'vercel-ip'}),null);
  assert.equal(sanitizeLocation({source:'gps',city:'Bekasi'}),null);
});
test('speedtest location survives reload and copy; legacy history stays unmodified and IP is omitted',()=>{
  const storage = new Storage(); saveResult(speed,storage);
  assert.equal(locationLabel(loadHistory(storage).items[0].location),'Tidak tercatat');
  saveResult({...speed,id:'new',location:{...client.location,country:client.country},ip:client.ip},storage);
  const result = loadHistory(storage).items.find(x=>x.id==='new');
  assert.equal(locationLabel(result.location),'Bekasi, Indonesia');
  assert.match(formatPublicResultText(result),/Lokasi perkiraan: Bekasi, Indonesia/);
  assert.doesNotMatch(storage.getItem(HISTORY_KEY),/8\.8\.8\.8|latitude|longitude/);
  assert.doesNotMatch(formatDiagnosticsJSON(result),/8\.8\.8\.8|latitude|longitude/);
});
test('video results persist verified 4K, loading time, buffering, network, provider and location',()=>{
  const storage=new Storage(); const result=video();
  assert.equal(saveVideoResult(result,storage).warning,null);
  const item=loadVideoHistory(storage).items[0];
  assert.equal(item.resolution,2160); assert.equal(item.sample.startupMs,850); assert.equal(item.sample.bufferCount,0);
  assert.equal(locationLabel(item.location),'Bekasi, Indonesia');
  assert.match(formatVideoResultText(item),/2160p \(4K\)/);
  assert.match(formatVideoResultText(item),/Lokasi perkiraan: Bekasi, Indonesia/);
  assert.doesNotMatch(storage.getItem(VIDEO_HISTORY_KEY),/8\.8\.8\.8|latitude|longitude/);
});
test('highest passing video resolution is derived, not trusted from saved summary',()=>{
  const result=validateVideoResult({...video(0,[sample(360),sample(720),sample(1080,{bufferMs:1000,bufferCount:2})]),resolution:2160});
  assert.equal(result.resolution,720); assert.equal(result.sample.resolution,720);
  const failed=validateVideoResult(video(1,[sample(360,{bufferMs:1000,bufferCount:2})]));
  assert.equal(failed.resolution,null);assert.equal(failed.sample.bufferCount,2);
});
test('incomplete or never played video and fabricated unsupported levels are not saved',()=>{
  const storage=new Storage();
  for(const result of [video(1,[sample(360)]), video(2,[sample(360,{startupMs:null,completed:false,reason:'network-error'})]), video(3,[sample(4320)]), video(4,[sample(360,{bufferMs:-1})])]) assert.ok(saveVideoResult(result,storage).warning);
  assert.equal(loadVideoHistory(storage).items.length,0);
});
test('video history is bounded, sorted, deduplicated, separate from old speed history and removable',()=>{
  const storage=new Storage(); saveResult(speed,storage);
  for(let i=0;i<25;i++) saveVideoResult(video(i),storage);
  saveVideoResult(video(24),storage);
  const items=loadVideoHistory(storage).items;
  assert.equal(items.length,MAX_VIDEO_HISTORY); assert.equal(items[0].id,'video-24'); assert.equal(items.at(-1).id,'video-5');
  clearVideoHistory(storage); assert.equal(loadVideoHistory(storage).items.length,0); assert.equal(loadHistory(storage).items.length,1);
  clearHistory(storage); assert.equal(loadHistory(storage).items.length,0);
});
test('video storage errors and corrupt records are reported without fabricated results',()=>{
  const storage=new Storage(); storage.setItem(VIDEO_HISTORY_KEY,'{"not":"array"}');
  assert.ok(loadVideoHistory(storage).warning); assert.deepEqual(loadVideoHistory(storage).items,[]);
  const blocked={getItem(){throw Error('denied')},setItem(){throw Error('denied')},removeItem(){throw Error('denied')}};
  assert.ok(saveVideoResult(video(),blocked).warning);assert.ok(clearVideoHistory(blocked).warning);
});
test('results and video pages expose history tables, location and copy controls',()=>{
  const results=readFileSync(new URL('../public/results.html',import.meta.url),'utf8');
  const page=readFileSync(new URL('../public/video.html',import.meta.url),'utf8');
  assert.match(results,/id="video-history-body"/); assert.equal((results.match(/<th scope="col">Lokasi perkiraan<\/th>/g)||[]).length,2);
  assert.match(page,/id="video-location"/); assert.match(page,/id="video-copy"/); assert.match(page,/\/results.html#video-history/);
});
