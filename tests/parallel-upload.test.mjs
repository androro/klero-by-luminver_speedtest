import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { measureUpload, UPLOAD_MAX_BYTES } from '../public/js/upload.js';

// These controlled ACKs model overlapping requests without pretending that
// browser Fetch exposes byte progress for an unacknowledged upload.
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function controlledUploads(context, { deferAbort = false } = {}) {
  let now = 0;
  const calls = [];
  const active = new Set();
  const waiting = [];
  context.mock.method(performance, 'now', () => now);
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = deferred();
    const reading = deferred();
    body.promise.catch(() => {});
    const call = {
      url, options, reading: reading.promise, aborted: false,
      acknowledge(at, data = { status: 'ok', receivedBytes: options.body.size }) {
        assert.ok(at >= now, 'test clock must remain monotonic');
        now = at;
        body.resolve(typeof data === 'string' ? data : JSON.stringify(data));
      },
      finishAbort() { body.reject(options.signal.reason); },
    };
    const onAbort = () => {
      call.aborted = true;
      if (!deferAbort) call.finishAbort();
    };
    options.signal.addEventListener('abort', onAbort, { once: true });
    active.add(call);
    calls.push(call);
    for (const waiter of waiting.splice(0)) waiter();
    return {
      ok: true, status: 200, headers: new Headers(), body: null,
      text() {
        reading.resolve();
        return body.promise.finally(() => {
          options.signal.removeEventListener('abort', onAbort);
          active.delete(call);
        });
      },
    };
  });
  return {
    calls, active,
    async waitFor(count) {
      while (calls.length < count) await new Promise(resolve => waiting.push(resolve));
      await Promise.all(calls.slice(0, count).map(call => call.reading));
    },
  };
}

function payload() { return new Blob([new Uint8Array(UPLOAD_MAX_BYTES)], { type: 'application/octet-stream' }); }
const serialOptions = { initialConcurrency: 1, maxConcurrency: 1, adaptive: false };
const parallelOptions = { initialConcurrency: 2, maxConcurrency: 2, adaptive: false };

test('parallel upload counts ACKed bytes over one common wall-clock interval', async (context) => {
  const transport = controlledUploads(context);
  const samples = [];
  const parent = new AbortController();
  const pending = measureUpload({
    payload: payload(), signal: parent.signal, warmup: false,
    maxBytes: 500_000, maxRequests: 2, ...parallelOptions,
    onSample: sample => samples.push(sample),
  });
  await transport.waitFor(2);
  assert.equal(samples.length, 0, 'received headers are not an upload acknowledgement');
  assert.equal(transport.active.size, 2);
  transport.calls[0].acknowledge(1000, { status: 'ok', receivedBytes: 250_000, readDurationMs: 0.2 });
  await setImmediate();
  assert.equal(samples.length, 1);
  assert.equal(samples[0].bytes, 250_000);
  assert.equal(samples[0].activeRequests, 1);
  transport.calls[1].acknowledge(1500, { status: 'ok', receivedBytes: 250_000, readDurationMs: 0.1 });
  const result = await pending;

  assert.equal(result.bytes, 500_000);
  assert.equal(result.durationMs, 1500);
  assert.equal(result.requestDurationSumMs, 2500, 'overlapping request durations are diagnostics, never the denominator');
  assert.equal(result.value, 500_000 * 8 / (1500 * 1000));
  assert.equal(result.timingBasis, 'phase-wall-clock');
  assert.equal(result.concurrencyPeak, 2);
  assert.equal(result.requests, 2);
  assert.equal(result.totalTransferredBytes, 500_000);
  assert.equal(result.warmup.bytes, 0);
  assert.equal(result.warmup.reason, 'disabled');
  assert.deepEqual(result.transfers.map(({ startMs, endMs, durationMs }) => ({ startMs, endMs, durationMs })), [
    { startMs: 0, endMs: 1000, durationMs: 1000 },
    { startMs: 0, endMs: 1500, durationMs: 1500 },
  ]);
  assert.deepEqual(result.transfers.map(transfer => transfer.serverReadMs), [0.2, 0.1]);
  assert.equal(samples.at(-1).averageMbps, result.value);
  assert.ok(samples.every(sample => sample.mbps === sample.averageMbps));
  assert.equal(samples.at(-1).activeRequests, 0);
  assert.ok(transport.calls.every(({ options }) => options.method === 'POST' && options.cache === 'no-store'));
  assert.equal(new Set(transport.calls.map(call => call.url)).size, 2, 'each request has its own cache-busting URL');
  assert.equal(transport.active.size, 0);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('upload warm-up uses real data, selects full payloads, and is excluded from the measured phase', async (context) => {
  const transport = controlledUploads(context);
  const stages = [];
  const samples = [];
  const pending = measureUpload({
    payload: payload(), maxBytes: 9_000_000, maxRequests: 3, ...parallelOptions,
    onWarmup: stage => stages.push(stage), onSample: sample => samples.push(sample),
  });
  await transport.waitFor(1);
  assert.equal(transport.calls[0].options.body.size, 1_000_000);
  assert.deepEqual(stages, [{ state: 'started', bytes: 0, durationMs: 0, requests: 0 }]);
  assert.equal(samples.length, 0);
  transport.calls[0].acknowledge(1500);
  await transport.waitFor(3);
  assert.deepEqual(transport.calls.map(call => call.options.body.size), [1_000_000, 4_000_000, 4_000_000]);
  assert.equal(samples.length, 0, 'warm-up is not mixed into the displayed measured average');
  transport.calls[1].acknowledge(2500);
  await setImmediate();
  transport.calls[2].acknowledge(3500);
  const result = await pending;

  assert.deepEqual(stages[1], { state: 'completed', bytes: 1_000_000, durationMs: 1500, requests: 1 });
  assert.equal(result.warmup.bytes, 1_000_000);
  assert.equal(result.warmup.durationMs, 1500);
  assert.equal(result.warmup.requests, 1);
  assert.equal(result.warmup.excluded, true);
  assert.equal(result.warmup.transfers.length, 1);
  assert.equal(result.bytes, 8_000_000);
  assert.equal(result.durationMs, 2000);
  assert.equal(result.value, 32);
  assert.equal(result.requests, 2);
  assert.equal(result.totalTransferredBytes, 9_000_000);
  assert.deepEqual(result.transfers.map(transfer => transfer.startMs), [0, 0]);
});

test('slow upload warm-up scales measured payloads toward a 1.5 second ACK', async (context) => {
  const transport = controlledUploads(context);
  const pending = measureUpload({ payload: payload(), maxRequests: 3, maxBytes: 3_000_000, ...parallelOptions });
  await transport.waitFor(1);
  transport.calls[0].acknowledge(5000);
  await transport.waitFor(3);
  assert.deepEqual(transport.calls.map(call => call.options.body.size), [1_000_000, 300_000, 300_000]);
  transport.calls[1].acknowledge(6000);
  await setImmediate();
  transport.calls[2].acknowledge(6500);
  const result = await pending;
  assert.equal(result.warmup.durationMs, 5000);
  assert.equal(result.durationMs, 1500, 'warm-up is outside the target and denominator');
  assert.equal(result.bytes, 600_000);
  assert.equal(result.value, 3.2);
});

test('total upload byte reservations include warm-up and never exceed the caller budget', async (context) => {
  const transport = controlledUploads(context);
  const pending = measureUpload({
    payload: payload(), maxBytes: 4_100_000, maxRequests: 80,
    initialConcurrency: 8, maxConcurrency: 8, adaptive: false,
  });
  await transport.waitFor(1);
  transport.calls[0].acknowledge(1000);
  await transport.waitFor(2);
  assert.equal(transport.calls.length, 2, 'one remaining payload reserves the entire measured byte budget before another launch');
  assert.equal(transport.calls[1].options.body.size, 3_100_000);
  transport.calls[1].acknowledge(2000);
  const result = await pending;
  assert.equal(result.totalTransferredBytes, 4_100_000);
  assert.equal(result.bytes, 3_100_000);
  assert.equal(result.stopReason, 'data-budget');
  assert.equal(result.concurrencyPeak, 1);
});

test('warm-up is skipped when it would leave insufficient data or request budget', async (context) => {
  const transport = controlledUploads(context);
  const stages = [];
  const pending = measureUpload({
    payload: payload(), maxBytes: 500_000, maxRequests: 2, ...parallelOptions,
    onWarmup: stage => stages.push(stage),
  });
  await transport.waitFor(2);
  assert.equal(stages[0].state, 'skipped');
  assert.equal(stages[0].reason, 'data-budget');
  transport.calls[0].acknowledge(500);
  await setImmediate();
  transport.calls[1].acknowledge(1000);
  const result = await pending;
  assert.equal(result.warmup.requests, 0);
  assert.equal(result.bytes, result.totalTransferredBytes);

  const second = measureUpload({
    payload: payload(), maxRequests: 1, ...serialOptions,
    onWarmup: stage => stages.push(stage),
  });
  await transport.waitFor(3);
  assert.equal(stages[1].reason, 'request-budget');
  transport.calls[2].acknowledge(2000);
  const secondResult = await second;
  assert.equal(secondResult.requests, 1);
  assert.equal(secondResult.warmup.requests, 0);
});

test('upload samples are throttled but the final ACKed result is always emitted', async (context) => {
  const transport = controlledUploads(context);
  const samples = [];
  const pending = measureUpload({
    payload: payload(), warmup: false, maxRequests: 3, maxBytes: 1_000_000,
    ...parallelOptions, onSample: sample => samples.push(sample),
  });
  await transport.waitFor(2);
  transport.calls[0].acknowledge(100);
  await transport.waitFor(3);
  assert.equal(transport.calls[2].options.body.size, 500_000, 'payload growth is bounded at 2x');
  transport.calls[1].acknowledge(150);
  await setImmediate();
  assert.equal(samples.length, 1, 'ACKs less than 200ms apart do not flood graph updates');
  transport.calls[2].acknowledge(175);
  const result = await pending;
  assert.equal(samples.length, 2);
  assert.equal(samples.at(-1).bytes, 1_000_000);
  assert.equal(samples.at(-1).durationMs, 175);
  assert.equal(samples.at(-1).mbps, result.value);
  assert.equal(samples.at(-1).activeRequests, 0);
});

test('upload cancellation aborts every parallel request and waits for each request to drain', async (context) => {
  const transport = controlledUploads(context, { deferAbort: true });
  const parent = new AbortController();
  let settled = false;
  const pending = measureUpload({
    payload: payload(), signal: parent.signal, warmup: false,
    initialConcurrency: 4, maxConcurrency: 4, adaptive: false,
  });
  pending.then(() => { settled = true; }, () => { settled = true; });
  await transport.waitFor(4);
  parent.abort(new DOMException('cancel all upload requests', 'AbortError'));
  await setImmediate();
  assert.ok(transport.calls.every(call => call.options.signal.aborted));
  assert.equal(settled, false, 'the session is retained while aborted requests still have pending cleanup');
  for (const call of transport.calls) call.finishAbort();
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(transport.active.size, 0);
  assert.equal(transport.calls.length, 4, 'no replacement request starts after cancellation');
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('an upload byte mismatch fails the phase and cancels siblings without producing a sample', async (context) => {
  const transport = controlledUploads(context);
  const samples = [];
  const pending = measureUpload({
    payload: payload(), warmup: false, ...parallelOptions,
    onSample: sample => samples.push(sample),
  });
  await transport.waitFor(2);
  transport.calls[0].acknowledge(300, { status: 'ok', receivedBytes: 249_999 });
  await assert.rejects(pending, error => error.code === 'UPLOAD_MISMATCH');
  assert.equal(samples.length, 0);
  assert.equal(transport.calls[1].options.signal.aborted, true);
  assert.equal(transport.active.size, 0);
  assert.equal(transport.calls.length, 2);
});

test('a failed warm-up is visible and never starts the measured upload phase', async (context) => {
  const transport = controlledUploads(context);
  const stages = [];
  const samples = [];
  const pending = measureUpload({
    payload: payload(), onWarmup: stage => stages.push(stage), onSample: sample => samples.push(sample),
  });
  await transport.waitFor(1);
  transport.calls[0].acknowledge(300, 'invalid server response');
  await assert.rejects(pending, error => error.code === 'INVALID_RESPONSE');
  assert.deepEqual(stages.map(stage => stage.state), ['started']);
  assert.equal(samples.length, 0);
  assert.equal(transport.calls.length, 1);
  assert.equal(transport.active.size, 0);
});

test('one upload timeout fails and aborts the whole parallel phase', async (context) => {
  const transport = controlledUploads(context);
  const parent = new AbortController();
  const pending = measureUpload({
    payload: payload(), signal: parent.signal, timeoutMs: 20, warmup: false,
    initialConcurrency: 3, maxConcurrency: 3, adaptive: false,
  });
  await transport.waitFor(3);
  await assert.rejects(pending, error => error.code === 'TIMEOUT');
  assert.ok(transport.calls.every(call => call.options.signal.aborted));
  assert.equal(transport.active.size, 0);
  assert.equal(transport.calls.length, 3);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('optional server-read diagnostics are sanitized and never replace the browser clock', async (context) => {
  const transport = controlledUploads(context);
  for (const invalid of [-1, '100', null]) {
    const count = transport.calls.length + 1;
    const pending = measureUpload({
      payload: payload(), warmup: false, maxRequests: 1, ...serialOptions,
    });
    await transport.waitFor(count);
    transport.calls.at(-1).acknowledge(count * 1000, {
      status: 'ok', receivedBytes: 250_000, readDurationMs: invalid,
    });
    const result = await pending;
    assert.equal(result.value, 2);
    assert.equal(result.transfers[0].serverReadMs, undefined);
    assert.equal(result.durationMs, 1000);
  }
});

test('sustained upload calibrates parallel warm-up and retains full payload under moderate concurrent ACK latency', async context => {
  const transport = controlledUploads(context);
  const activity = [], stages = [];
  const pending = measureUpload({ payload: payload(), sustained: true, calibrate: true,
    maxBytes: 29_000_000, maxRequests: 8, initialConcurrency: 4, maxConcurrency: 4, adaptive: false,
    onActivity: state => activity.push(state), onWarmup: state => stages.push(state) });
  await transport.waitFor(1);
  transport.calls[0].acknowledge(1100);
  await transport.waitFor(3);
  assert.deepEqual(transport.calls.slice(1, 3).map(c => c.options.body.size), [4_000_000, 4_000_000]);
  transport.calls[1].acknowledge(3000);
  await setImmediate();
  assert.equal(transport.calls.length, 3, 'pilot drains before the measured clock starts');
  transport.calls[2].acknowledge(3200);
  await transport.waitFor(7);
  assert.equal(stages.at(-1).requests, 3);
  assert.equal(activity.at(-1).activeRequests, 4);
  assert.equal(activity.at(-1).confirmedBytes, 0);
  transport.calls[3].acknowledge(7000);
  await transport.waitFor(8);
  assert.equal(transport.calls[7].options.body.size, 4_000_000, 'do not shrink because a single parallel ACK took 3.8 s');
  for (let i = 4; i < 8; i++) {
    transport.calls[i].acknowledge(7100 + (i - 4) * 100);
    await setImmediate();
  }
  const result = await pending;
  assert.equal(result.warmup.bytes, 9_000_000);
  assert.equal(result.warmup.durationMs, 3200);
  assert.equal(result.bytes, 20_000_000);
  assert.equal(result.totalTransferredBytes, 29_000_000);
  assert.equal(result.durationMs, 4200);
  assert.equal(result.value, 20_000_000 * 8 / (4200 * 1000));
  assert.equal(result.concurrencyPeak, 4);
  assert.equal(activity.at(-1).activeRequests, 0);
  assert.equal(activity.at(-1).confirmedBytes, 20_000_000);
  assert.equal(activity.at(-1).completedRequests, 5);
});

test('cancel during parallel calibration closes both requests without entering measured phase', async context => {
  const transport = controlledUploads(context);
  const parent = new AbortController();
  const activity = [];
  const pending = measureUpload({ payload: payload(), signal: parent.signal, sustained: true, calibrate: true,
    maxBytes: 29_000_000, maxRequests: 8, initialConcurrency: 4, maxConcurrency: 4, onActivity: state => activity.push(state) });
  await transport.waitFor(1);
  transport.calls[0].acknowledge(1000);
  await transport.waitFor(3);
  parent.abort(new DOMException('cancel pilot', 'AbortError'));
  await assert.rejects(pending, /cancel pilot/);
  assert.equal(transport.active.size, 0);
  assert.equal(transport.calls.length, 3);
  assert.equal(activity.length, 0);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});


test('resilient upload uses small payloads and serial requests on a slow pilot', async context => {
  const transport = controlledUploads(context);
  const pending = measureUpload({ payload:payload(), resilient:true, warmup:true, sustained:true, calibrate:true, initialConcurrency:4, maxConcurrency:12, maxRequests:3, targetMs:10000 });
  await transport.waitFor(1);
  assert.equal(transport.calls[0].options.body.size, 16000);
  transport.calls[0].acknowledge(8000);
  await transport.waitFor(2);
  assert.equal(transport.calls[1].options.body.size, 5000);
  assert.equal(transport.active.size, 1);
  transport.calls[1].acknowledge(12000);
  await transport.waitFor(3);
  assert.equal(transport.active.size, 1);
  transport.calls[2].acknowledge(16000);
  const result = await pending;
  assert.equal(result.concurrencyPeak, 1);
  assert.equal(result.warmup.bytes,16000);
  assert.equal(result.bytes,10000);
  assert.equal(result.durationMs,8000);
});
