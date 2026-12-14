import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEventListeners, once } from 'node:events';
import { createServer } from 'node:http';
import { measureDownload } from '../public/js/download.js';
import { measureUpload } from '../public/js/upload.js';
import { runTransferPool } from '../public/js/transfer-pool.js';
import { mbps } from '../public/js/utils.js';

// Controlled local latency and actual HTTP payloads expose overlapping requests.
// These fixtures validate the engine; their Mbps are not internet-speed results.
const nativeFetch = globalThis.fetch;
const fixedWorkers = concurrency => ({
  warmup: false, initialConcurrency: concurrency, maxConcurrency: concurrency,
  adaptive: false, targetMs: 10_000, timeoutMs: 2000,
});

function closeEnough(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= Math.max(1e-6, Math.abs(expected) * 1e-12),
    message || String(actual) + ' differs from ' + String(expected));
}

function assertPhaseClock(result) {
  assert.equal(result.timingBasis, 'phase-wall-clock');
  const lastResponseEnd = Math.max(...result.transfers.map(item => item.endMs));
  closeEnough(result.durationMs, lastResponseEnd);
  closeEnough(result.requestDurationSumMs, result.transfers.reduce((sum, item) => sum + item.durationMs, 0));
  closeEnough(result.value, mbps(result.bytes, result.durationMs));
  assert.equal(result.bytes, result.transfers.reduce((sum, item) => sum + item.bytes, 0));
  for (const item of result.transfers) {
    assert.ok(item.startMs >= 0 && item.endMs > item.startMs);
    closeEnough(item.durationMs, item.endMs - item.startMs);
  }
}

async function waitUntil(predicate, description, timeoutMs = 2000) {
  const deadline = performance.now() + timeoutMs;
  while (!predicate()) {
    if (performance.now() >= deadline) throw new Error('Timed out: ' + description);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function startFixture(context, { mode = 'normal' } = {}) {
  const observations = {
    requests: [], activeDownloads: 0, activeUploads: 0, peakDownloads: 0,
    peakUploads: 0, downloadBytes: 0, uploadBytes: 0, timers: new Set(),
  };
  const chunk = Buffer.alloc(250_000, 0xa5);
  let downloadIndex = 0;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://fixture.local').pathname;
    const downloadMatch = /^\/assets\/payloads\/(1|5|10)mb\.bin$/.exec(path);
    const ownTimers = new Set();
    const later = (callback, delay) => {
      const timer = setTimeout(() => {
        ownTimers.delete(timer);
        observations.timers.delete(timer);
        callback();
      }, delay);
      ownTimers.add(timer);
      observations.timers.add(timer);
    };
    res.once('close', () => {
      for (const timer of ownTimers) {
        clearTimeout(timer);
        observations.timers.delete(timer);
      }
      ownTimers.clear();
    });
    if (downloadMatch) {
      const index = downloadIndex++;
      const expected = Number(downloadMatch[1]) * 1_000_000;
      observations.activeDownloads += 1;
      observations.peakDownloads = Math.max(observations.peakDownloads, observations.activeDownloads);
      res.once('close', () => { observations.activeDownloads -= 1; });
      if (mode === 'failure' && index === 0) {
        later(() => {
          res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end('{"status":"error"}');
        }, 35);
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream', 'Content-Length': String(expected),
        'Cache-Control': 'no-store, no-transform',
      });
      res.flushHeaders();
      if (mode === 'stalled') return;
      let sent = 0;
      const send = () => {
        if (res.destroyed) return;
        const bytes = Math.min(chunk.length, expected - sent);
        res.write(chunk.subarray(0, bytes));
        sent += bytes;
        observations.downloadBytes += bytes;
        if (sent === expected) res.end();
        else later(send, 25);
      };
      later(send, mode === 'normal' ? 90 : 20);
      return;
    }
    if (path === '/api/upload') {
      observations.activeUploads += 1;
      observations.peakUploads = Math.max(observations.peakUploads, observations.activeUploads);
      res.once('close', () => { observations.activeUploads -= 1; });
      let receivedBytes = 0;
      const readStartedAt = performance.now();
      req.on('data', data => { receivedBytes += data.length; observations.uploadBytes += data.length; });
      req.once('end', () => {
        const readDurationMs = performance.now() - readStartedAt;
        later(() => {
          const body = JSON.stringify({ status: 'ok', receivedBytes, readDurationMs });
          res.writeHead(200, {
            'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)),
            'Cache-Control': 'no-store',
          });
          res.end(body);
        }, 160);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  context.mock.method(globalThis, 'fetch', (input, init = {}) => {
    const url = new URL(input, base);
    observations.requests.push({ path: url.pathname, url: url.href, signal: init.signal, bytes: init.body?.size });
    return nativeFetch(url, init);
  });
  context.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    for (const timer of observations.timers) clearTimeout(timer);
  });
  return observations;
}

test('two overlapping 1 MB reports use one 1-second interval, not two summed seconds', async context => {
  let clock = 0;
  context.mock.method(performance, 'now', () => clock);
  const completions = [];
  const pending = runTransferPool({
    targetMs: 10_000, maxBytes: 2_000_000, maxRequests: 2,
    initialConcurrency: 2, maxConcurrency: 2, adaptive: false,
    chooseTask: () => ({ bytes: 1_000_000 }),
    transfer: (task, { startedAt, requestId }) => new Promise(resolve => {
      completions.push(() => resolve({
        bytes: task.bytes, requestId, startedAt, endedAt: clock,
        durationMs: clock - startedAt, headersMs: 100,
      }));
    }),
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 2, 'both transfers must launch before either finishes');
  clock = 1000;
  completions.forEach(complete => complete());
  const result = await pending;
  assert.equal(result.concurrencyPeak, 2);
  assert.equal(result.durationMs, 1000);
  assert.equal(result.transfers.reduce((sum, item) => sum + item.durationMs, 0), 2000);
  assert.equal(mbps(result.transfers.reduce((sum, item) => sum + item.bytes, 0), result.durationMs), 16);
  assert.equal(result.reservedBytes, 2_000_000);
});

test('parallel reservations never overspend the remaining data or request budget', async context => {
  let clock = 0;
  context.mock.method(performance, 'now', () => clock);
  const reservations = [];
  const result = await runTransferPool({
    targetMs: 10_000, maxBytes: 7, maxRequests: 5,
    initialConcurrency: 4, maxConcurrency: 4, adaptive: false,
    chooseTask: ({ remainingBytes }) => {
      reservations.push(remainingBytes);
      return { bytes: Math.min(3, remainingBytes) };
    },
    transfer: async (task, { startedAt }) => {
      await Promise.resolve();
      clock += 10;
      return { bytes: task.bytes, startedAt, endedAt: clock, durationMs: clock - startedAt };
    },
  });
  assert.deepEqual(reservations, [7, 4, 1]);
  assert.equal(result.reservedBytes, 7);
  assert.equal(result.requests, 3);
  assert.equal(result.concurrencyPeak, 3);
  assert.equal(result.transfers.reduce((sum, item) => sum + item.bytes, 0), 7);
});

test('the soft deadline stops new launches but includes the tail of already active transfers', async context => {
  let clock = 0;
  context.mock.method(performance, 'now', () => clock);
  const finish = [];
  const pending = runTransferPool({
    targetMs: 100, maxBytes: 10, maxRequests: 10,
    initialConcurrency: 2, maxConcurrency: 2, adaptive: false,
    chooseTask: () => ({ bytes: 1 }),
    transfer: (task, { startedAt }) => new Promise(resolve => {
      finish.push(() => resolve({ bytes: task.bytes, startedAt, endedAt: clock, durationMs: clock - startedAt }));
    }),
  });
  await new Promise(resolve => setImmediate(resolve));
  clock = 150;
  finish[0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finish.length, 2, 'the first completion after target must not schedule a replacement');
  clock = 200;
  finish[1]();
  const result = await pending;
  assert.equal(result.requests, 2);
  assert.equal(result.durationMs, 200, 'the last active response remains inside the interval');
  assert.equal(result.stopReason, 'duration');
});

test('adaptive workers probe higher concurrency only after measured completion windows', async context => {
  let clock = 0;
  context.mock.method(performance, 'now', () => clock);
  const completions = [];
  const pending = runTransferPool({
    targetMs: 10_000, maxBytes: 14, maxRequests: 14,
    initialConcurrency: 2, maxConcurrency: 8, adaptive: true,
    chooseTask: () => ({ bytes: 1 }),
    transfer: (task, { startedAt }) => new Promise(resolve => {
      completions.push(() => resolve({ bytes: task.bytes, startedAt, endedAt: clock, durationMs: clock - startedAt }));
    }),
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 2);
  clock = 800;
  completions.splice(0).forEach(complete => complete());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 4, 'the first completed observation window probes four requests');
  clock = 1600;
  completions.splice(0).forEach(complete => complete());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 8, 'a measured improvement permits the next probe');
  clock = 2400;
  completions.splice(0).forEach(complete => complete());
  const result = await pending;
  assert.equal(result.concurrencyPeak, 8);
  assert.deepEqual(result.concurrencyTimeline, [
    { atMs: 0, concurrency: 2, reason: 'initial' },
    { atMs: 800, concurrency: 4, reason: 'probe' },
    { atMs: 1600, concurrency: 8, reason: 'improved' },
  ]);
  assert.equal(result.requests, 14);
});

test('adaptive workers reduce the target after a slower probe without inventing capacity', async context => {
  let clock = 0;
  context.mock.method(performance, 'now', () => clock);
  const completions = [];
  const pending = runTransferPool({
    targetMs: 10_000, maxBytes: 10, maxRequests: 10,
    initialConcurrency: 2, maxConcurrency: 8, adaptive: true,
    chooseTask: () => ({ bytes: 1 }),
    transfer: (task, { startedAt }) => new Promise(resolve => {
      completions.push(() => resolve({ bytes: task.bytes, startedAt, endedAt: clock, durationMs: clock - startedAt }));
    }),
  });
  await new Promise(resolve => setImmediate(resolve));
  clock = 800;
  completions.splice(0).forEach(complete => complete());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 4);
  clock = 4000;
  completions.splice(0).forEach(complete => complete());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 2, 'poor observed gain backs off, rather than blindly reaching eight requests');
  clock = 4800;
  completions.splice(0).forEach(complete => complete());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length, 2);
  clock = 5600;
  completions.splice(0).forEach(complete => complete());
  const result = await pending;
  assert.equal(result.concurrencyPeak, 4);
  assert.equal(result.concurrency, 2);
  assert.deepEqual(result.concurrencyTimeline.at(-1), { atMs: 4000, concurrency: 2, reason: 'backoff' });
  assert.equal(result.requests, 10);
});

test('real parallel HTTP downloads overlap and measure aggregate bytes over the shared phase', { timeout: 8000 }, async context => {
  const observations = await startFixture(context);
  const serial = await measureDownload({ ...fixedWorkers(1), maxBytes: 4_000_000, maxRequests: 4 });
  assert.equal(observations.peakDownloads, 1);
  const parallel = await measureDownload({ ...fixedWorkers(4), maxBytes: 4_000_000, maxRequests: 4 });
  assert.equal(observations.peakDownloads, 4);
  assert.equal(serial.bytes, 4_000_000);
  assert.equal(parallel.bytes, serial.bytes);
  assert.equal(parallel.concurrencyPeak, 4);
  assertPhaseClock(serial);
  assertPhaseClock(parallel);
  assert.ok(parallel.requestDurationSumMs > parallel.durationMs * 2.5, 'overlapping durations must not become the denominator');
  assert.ok(parallel.durationMs < serial.durationMs * 0.7, 'parallel requests should overlap the controlled per-request wait');
  assert.equal(observations.downloadBytes, 8_000_000);
  assert.equal(new Set(observations.requests.map(item => item.url)).size, observations.requests.length);
});

test('real parallel HTTP uploads count only server-acknowledged bytes over the shared phase', { timeout: 8000 }, async context => {
  const observations = await startFixture(context);
  const payload = new Blob([new Uint8Array(250_000)]);
  const options = { payload, maxRequestBytes: 250_000, maxBytes: 1_000_000, maxRequests: 4 };
  const serial = await measureUpload({ ...fixedWorkers(1), ...options });
  assert.equal(observations.peakUploads, 1);
  const samples = [];
  const parallel = await measureUpload({ ...fixedWorkers(4), ...options, onSample: item => samples.push(item) });
  assert.equal(observations.peakUploads, 4);
  assert.equal(serial.bytes, 1_000_000);
  assert.equal(parallel.bytes, serial.bytes);
  assert.equal(parallel.concurrencyPeak, 4);
  assertPhaseClock(serial);
  assertPhaseClock(parallel);
  assert.ok(parallel.requestDurationSumMs > parallel.durationMs * 2.5);
  assert.ok(parallel.durationMs < serial.durationMs * 0.7);
  assert.equal(observations.uploadBytes, 2_000_000);
  closeEnough(samples.at(-1).averageMbps, parallel.value);
  assert.ok(samples.every(item => item.mbps === item.averageMbps));
});

test('download warm-up consumes the same budget and is excluded from measured bytes and time', { timeout: 6000 }, async context => {
  const observations = await startFixture(context);
  const warmupEvents = [];
  const samples = [];
  const result = await measureDownload({
    ...fixedWorkers(4), warmup: true, maxBytes: 5_000_000, maxRequests: 5,
    onWarmup: event => warmupEvents.push(event),
    onSample: event => {
      assert.equal(warmupEvents.at(-1)?.state, 'completed', 'no fabricated speed points during warm-up');
      samples.push(event);
    },
  });
  assert.deepEqual(warmupEvents.map(event => event.state), ['started', 'completed']);
  assert.equal(result.warmup.excluded, true);
  assert.equal(result.warmup.bytes, 1_000_000);
  assert.equal(result.warmup.requests, 1);
  assert.equal(result.warmup.transfers.length, 1);
  assert.equal(result.bytes, 4_000_000);
  assert.equal(result.decodedBytes, 4_000_000);
  assert.equal(result.totalTransferredBytes, 5_000_000);
  assert.equal(result.requests, 4);
  assert.equal(observations.requests.length, 5);
  assert.equal(observations.downloadBytes, 5_000_000);
  assertPhaseClock(result);
  closeEnough(samples.at(-1).averageMbps, result.value);
  assert.ok(result.warmup.durationMs > 0);
});

test('download skips warm-up when the budget cannot leave a measured payload', { timeout: 4000 }, async context => {
  const observations = await startFixture(context);
  const warmupEvents = [];
  const result = await measureDownload({
    ...fixedWorkers(4), warmup: true, maxBytes: 1_000_000, maxRequests: 3,
    onWarmup: event => warmupEvents.push(event),
  });
  assert.equal(warmupEvents.length, 1);
  assert.equal(warmupEvents[0].state, 'skipped');
  assert.equal(result.warmup.bytes, 0);
  assert.equal(result.warmup.requests, 0);
  assert.equal(result.bytes, 1_000_000);
  assert.equal(observations.requests.length, 1);
});

test('cancelling four live download streams drains every request and schedules nothing afterward', { timeout: 5000 }, async context => {
  const observations = await startFixture(context);
  const parent = new AbortController();
  const pending = measureDownload({
    ...fixedWorkers(4), signal: parent.signal, maxBytes: 36_000_000, maxRequests: 16,
  });
  const outcome = pending.then(value => ({ value }), error => ({ error }));
  await waitUntil(() => observations.activeDownloads === 4 && observations.downloadBytes > 0, 'four active streams with actual received payload');
  parent.abort(new DOMException('Cancelled by parallel HTTP fixture.', 'AbortError'));
  assert.equal((await outcome).error?.name, 'AbortError');
  await waitUntil(() => observations.activeDownloads === 0, 'all streams closed after cancellation');
  assert.equal(observations.requests.length, 4);
  assert.ok(observations.requests.every(item => item.signal.aborted));
  assert.equal(observations.timers.size, 0);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
  const bytesAtCancel = observations.downloadBytes;
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(observations.downloadBytes, bytesAtCancel);
  assert.equal(observations.requests.length, 4);
});

test('one failed live download aborts sibling streams before rejecting the phase', { timeout: 5000 }, async context => {
  const observations = await startFixture(context, { mode: 'failure' });
  const parent = new AbortController();
  await assert.rejects(measureDownload({
    ...fixedWorkers(4), signal: parent.signal, maxBytes: 36_000_000, maxRequests: 16,
  }), error => error.code === 'HTTP_ERROR' && error.status === 503);
  await waitUntil(() => observations.activeDownloads === 0, 'all sibling streams closed after failure');
  assert.equal(observations.requests.length, 4);
  assert.ok(observations.requests.slice(1).every(item => item.signal.aborted));
  assert.equal(observations.timers.size, 0);
  assert.equal(parent.signal.aborted, false, 'an internal failure must not mutate the caller AbortController');
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
  const written = observations.downloadBytes;
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(observations.requests.length, 4);
  assert.equal(observations.downloadBytes, written);
});

test('a timed-out parallel request aborts and closes every other stalled download', { timeout: 5000 }, async context => {
  const observations = await startFixture(context, { mode: 'stalled' });
  await assert.rejects(measureDownload({
    ...fixedWorkers(4), timeoutMs: 90, maxBytes: 36_000_000, maxRequests: 16,
  }), error => error.code === 'TIMEOUT');
  await waitUntil(() => observations.activeDownloads === 0, 'all stalled siblings closed after timeout');
  assert.equal(observations.requests.length, 4);
  assert.ok(observations.requests.every(item => item.signal.aborted));
  assert.equal(observations.timers.size, 0);
});

test('cancelling parallel uploads closes every pending acknowledgement and its server timer', { timeout: 5000 }, async context => {
  const observations = await startFixture(context);
  const parent = new AbortController();
  const samples = [];
  const pending = measureUpload({
    ...fixedWorkers(4), signal: parent.signal,
    payload: new Blob([new Uint8Array(250_000)]), maxRequestBytes: 250_000,
    maxBytes: 2_000_000, maxRequests: 8,
    onSample: item => samples.push(item),
  });
  const outcome = pending.then(value => ({ value }), error => ({ error }));
  await waitUntil(() => observations.activeUploads === 4 && observations.uploadBytes === 1_000_000,
    'four fully received uploads awaiting their ACK');
  assert.equal(samples.length, 0, 'server arrival alone is not a client-verified acknowledgement');
  parent.abort(new DOMException('Cancelled while waiting for parallel upload ACKs.', 'AbortError'));
  assert.equal((await outcome).error?.name, 'AbortError');
  await waitUntil(() => observations.activeUploads === 0, 'every upload response socket closed');
  assert.equal(observations.requests.length, 4);
  assert.ok(observations.requests.every(item => item.signal.aborted));
  assert.equal(observations.timers.size, 0);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(samples.length, 0);
  assert.equal(observations.requests.length, 4, 'no replacement uploads start after cancellation');
});

test('sustained calibration uses actual HTTP byte counts and drains before measured phase', { timeout: 8000 }, async context => {
  const observations = await startFixture(context);
  const activities = [];
  const result = await measureUpload({ payload: new Blob([new Uint8Array(250_000)]),
    maxRequestBytes: 250_000, maxBytes: 1_750_000, maxRequests: 7,
    targetMs: 5000, timeoutMs: 2000, initialConcurrency: 4, maxConcurrency: 4,
    adaptive: false, sustained: true, calibrate: true, onActivity: state => activities.push(state) });
  assert.equal(result.warmup.requests, 3);
  assert.equal(result.warmup.bytes, 750_000);
  assert.equal(result.bytes, 1_000_000);
  assert.equal(result.totalTransferredBytes, 1_750_000);
  assert.equal(observations.uploadBytes, result.totalTransferredBytes);
  assert.equal(result.concurrencyPeak, 4);
  assert.equal(activities.at(-1).activeRequests, 0);
  assert.equal(activities.at(-1).confirmedBytes, result.bytes);
  assertPhaseClock(result);
});

test('sustained tuning evaluates the capped probe and returns to the previous bound on poor throughput', async context => {
  let clock = 0;
  context.mock.method(performance, 'now', () => clock);
  const completions = [];
  const pending = runTransferPool({ targetMs: 20_000, maxBytes: 20, maxRequests: 20,
    initialConcurrency: 4, maxConcurrency: 6, adaptive: true, tuningMode: 'sustained',
    chooseTask: () => ({bytes:1}), transfer: (task,{startedAt}) => new Promise(resolve => completions.push(() => resolve({bytes:1,startedAt,endedAt:clock}))) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length,4);
  clock = 1000;
  completions.splice(0).forEach(f=>f());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length,6);
  clock = 9000;
  completions.splice(0).forEach(f=>f());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions.length,4);
  for (const t of [10000,11000,12000]) {
    clock=t; completions.splice(0).forEach(f=>f());
    await new Promise(resolve=>setImmediate(resolve));
  }
  const result=await pending;
  assert.deepEqual(result.concurrencyTimeline.map(t=>[t.concurrency,t.reason]),[[4,'initial'],[6,'probe'],[4,'backoff']]);
  assert.equal(result.requests,20);
});
