import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ipLocation } from '../lib/ip-location.js';
import { connectionPresentation } from '../public/js/connection-presentation.js';
import { playTrial, runVideoTest, qualifies, LEVELS } from '../public/js/video-test.js';
import { createDevServer } from '../scripts/dev.mjs';
const h = {'x-vercel-ip-city':'S%C3%A3o%20Paulo','x-vercel-ip-country':'BR','x-vercel-ip-country-region':'SP'};
test('location is derived from trusted deployment metadata only, not local headers', () => {
  assert.equal(ipLocation(h,'8.8.8.8',false),null); assert.equal(ipLocation(h,null,true),null);
  assert.deepEqual(ipLocation(h,'8.8.8.8',true),{city:'São Paulo',countryCode:'BR',region:'SP',source:'vercel-ip'});
  assert.equal(ipLocation({'x-vercel-ip-city':'%x'},'8.8.8.8',true),null);
});
test('location display prefers city and country, falls back to known country', () => {
  assert.equal(connectionPresentation({client:{ip:'8.8.8.8',location:ipLocation(h,'8.8.8.8',true)}}).location,'São Paulo, Brasil');
  assert.equal(connectionPresentation({client:{ip:'8.8.8.8',country:'Indonesia'}}).location,'Indonesia');
  assert.equal(connectionPresentation({client:{}}).location,'Tidak tersedia');
});
class Media extends EventTarget {
  videoHeight=720; duration=8; currentTime=0; ended=false; src=''; paused=false;
  play(){return Promise.resolve();} pause(){this.paused=true;} load(){} removeAttribute(){this.src='';}
  fire(name){this.dispatchEvent(new Event(name));}
}
test('real-event model separates initial loading from subsequent buffering and releases media', async () => {
  const media=new Media(); let t=0;
  const pending=playTrial(media,720,{now:()=>t});
  t=100; media.fire('waiting'); t=600; media.fire('playing');
  t=1000; media.fire('waiting'); t=1400; media.fire('playing');
  t=9000; media.ended=true; media.fire('ended');
  const result=await pending;
  assert.equal(result.startupMs,600); assert.equal(result.bufferMs,400); assert.equal(result.bufferCount,1);
  assert.equal(qualifies(result),true); assert.equal(media.src,''); assert.equal(media.paused,true);
});
test('cancel releases media and does not report a fabricated result',async()=>{
  const media=new Media();const controller=new AbortController();
  const pending=playTrial(media,720,{signal:controller.signal}); controller.abort();
  await assert.rejects(pending,{name:'AbortError'}); assert.equal(media.src,'');
});
test('ascending test stops at first unsuccessful clip and reports the best verified level', async()=>{
  const calls=[];const result=await runVideoTest(null,{trial:async(_,resolution)=>{calls.push(resolution);return {resolution,height:resolution,completed:true,startupMs:1000,bufferMs:resolution>=1080?1000:0,bufferCount:0};}});
  assert.deepEqual(calls,[360,720,1080]);assert.equal(result.resolution,720);assert.equal(result.sample.resolution,720);
});
test('resolution cannot exceed 2160 and mismatched media does not qualify',async()=>{
  const result=await runVideoTest(null,{trial:async(_,resolution)=>({resolution,height:resolution,completed:true,startupMs:300,bufferMs:0})});
  assert.equal(result.resolution,2160); assert.equal(result.results.length,LEVELS.length);
  assert.equal(qualifies({resolution:2160,height:1080,completed:true,startupMs:300,bufferMs:0}),false);
});
test('video page and all clips are served with correct MIME, cache prevention and byte ranges',async()=>{
  const server=createDevServer();server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
  try {
    const page=await fetch(base+'/video.html');assert.equal(page.status,200);assert.match(await page.text(),/id="video-start"/);
    for(const level of LEVELS){const response=await fetch(`${base}/assets/video/${level}.mp4`,{headers:{Range:'bytes=0-63'}});assert.equal(response.status,206);assert.equal(response.headers.get('content-type'),'video/mp4');assert.match(response.headers.get('cache-control'),/no-store/);assert.equal((await response.arrayBuffer()).byteLength,64);}
    const invalid=await fetch(base+'/assets/video/360.mp4',{headers:{Range:'bytes=999999999-'}});assert.equal(invalid.status,416);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
