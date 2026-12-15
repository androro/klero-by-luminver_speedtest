import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { measureWithLoadedLatency, summarizeLoadedLatency } from '../public/js/loaded-latency.js';
import { SpeedtestController } from '../public/js/speedtest.js';
import { validateResult, formatPublicResultText, formatDiagnosticsJSON } from '../public/js/results.js';
import { sleep } from '../public/js/utils.js';

const nativeFetch = globalThis.fetch;
const baselineResult = { id: 'legacy', timestamp: '2026-12-15T00:00:00Z', download: 10, upload: 5, ping: 30, jitter: 2 };

test('loaded latency uses median, requires two valid samples, and caps storage', () => {
  assert.deepEqual(summarizeLoadedLatency([40, 10, 20, NaN, -1, 0]), {value: 20, samples: [40,10,20]});
  assert.deepEqual(summarizeLoadedLatency([10]), {value: null, samples: [10]});
  assert.equal(summarizeLoadedLatency(Array(100).fill(30)).samples.length, 16);
});

test('legacy history does not invent loaded latency; new history derives it from valid samples', () => {
  assert.equal(validateResult(baselineResult).details.loadedLatency, undefined);
  const clean = validateResult({...baselineResult, details: {loadedLatency: {download: {value: 999, samples: [30,50]}, upload: {value: 1, samples: [10]}}}});
  assert.equal(clean.details.loadedLatency.download.value, 40);
  assert.equal(clean.details.loadedLatency.upload.value, null);
  assert.equal(JSON.parse(formatDiagnosticsJSON(clean)).details.loadedLatency.download.value, 40);
  const copied = formatPublicResultText(clean);
  assert.match(copied, /Download latency: 40,00 ms/);
  assert.match(copied, /Upload latency: Tidak tersedia/);
  assert.doesNotMatch(copied, /ACK|body HTTP|request paralel/);
});

test('real HTTP probes overlap both measured transfer phases and persist separate samples', async () => {
  let active = null;
  const observed = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const json = data => {res.setHeader('Content-Type','application/json'); res.setHeader('Cache-Control','no-store'); res.end(JSON.stringify(data));};
    if (url.pathname === '/api/info') return json({status:'ok', server:{name:'Local', platform:'local'}, limits:{uploadMaxBytes:250000}});
    if (url.pathname === '/api/ping') {
      const phase = url.searchParams.get('loaded');
      if (phase) observed.push({ phase, active });
      return json({status:'ok'});
    }
    if (url.pathname === '/assets/payloads/1mb.bin') {
      active = 'download';
      res.writeHead(200, {'Content-Type':'application/octet-stream','Content-Length':'1000000','Cache-Control':'no-store'});
      res.write(Buffer.alloc(500000));
      const timer = setTimeout(() => { active = null; res.end(Buffer.alloc(500000)); }, 1350);
      res.on('close', () => clearTimeout(timer));
      return;
    }
    if (url.pathname === '/api/upload') {
      active = 'upload'; let bytes = 0;
      req.on('data', chunk => bytes += chunk.length);
      req.on('end', () => {
        const timer = setTimeout(() => {active = null; json({status:'ok',receivedBytes:bytes});}, 1350);
        res.on('close', () => clearTimeout(timer));
      });
      return;
    }
    res.writeHead(404);res.end();
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  globalThis.fetch = (input, init) => nativeFetch(new URL(input, origin), init);
  try {
    const serial = {warmup:false,initialConcurrency:1,maxConcurrency:1,adaptive:false,maxRequests:1};
    const controller = new SpeedtestController({loadedLatency:true,ping:{sampleCount:3,intervalMs:0},download:{...serial,maxBytes:1000000},upload:{...serial,maxBytes:250000}});
    const result = await controller.start();
    assert.ok(validateResult(result));
    for (const phase of ['download','upload']) {
      assert.ok(result.details.loadedLatency[phase].samples.length >= 2);
      assert.ok(result.details.loadedLatency[phase].value > 0);
      assert.ok(observed.filter(x=>x.phase===phase).every(x=>x.active===phase));
      assert.ok(Math.abs(result[phase]-result.details[phase].bytes*8/result.details[phase].durationMs/1000) < 1e-8);
    }
    assert.equal(result.details.pingSamples.length,3);
  } finally {globalThis.fetch=nativeFetch;server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));}
});

test('failed probes leave latency unavailable without failing the transfer', async context => {
  context.mock.method(globalThis,'fetch',async()=>new Response('{"status":"error"}', {status:503}));
  const result = await measureWithLoadedLatency('download', async start => {start(performance.now());await sleep(60);return {durationMs:60};},{initialDelayMs:0,intervalMs:10});
  assert.deepEqual(result.latency,{value:null,samples:[]});
});

test('cancellation aborts pending probe and schedules no later requests', async context => {
  const controller = new AbortController(); let calls=0, pending=0;
  context.mock.method(globalThis,'fetch',async (_url,{signal})=>{calls++;pending++; try { await sleep(5000,signal); } finally {pending--;} });
  const task = measureWithLoadedLatency('upload', async start => {start(performance.now()); await sleep(5000,controller.signal); return {durationMs:5000};}, {signal:controller.signal,initialDelayMs:0,intervalMs:10});
  await sleep(30); controller.abort();
  await assert.rejects(task,{name:'AbortError'});
  assert.equal(pending,0); const count=calls; assert.ok(count>0);
  await sleep(30);assert.equal(calls,count);
});

test('very short phases do not schedule probes or invent latency', async context => {
  const fetchMock = context.mock.method(globalThis,'fetch',async()=>{throw new Error('Unexpected probe');});
  const result = await measureWithLoadedLatency('download',async start=>{start(performance.now());return {durationMs:1};});
  assert.equal(fetchMock.mock.callCount(),0);assert.equal(result.latency.value,null);
});
