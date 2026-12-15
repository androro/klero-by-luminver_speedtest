import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import { deflateRawSync } from 'node:zlib';
import { measureDownload } from '../public/js/download.js';
import { measureUpload, createUploadPayload } from '../public/js/upload.js';

// Keep the legacy integrity fixtures serial; parallel scheduling is tested separately.
const serialTransfers = { warmup: false, initialConcurrency: 1, maxConcurrency: 1, adaptive: false };


// Controlled byte streams and clocks below are unit-test fixtures only. The
// application contains no fixture rates, simulated transfers or result values.
function clockFor(context) {
  let elapsed = 0;
  context.mock.method(performance, 'now', () => elapsed);
  return { advance(ms) { elapsed += ms; } };
}

function streamResponse(clock, { bytes = 1_000_000, durationMs = 1_000, chunks = 4, headers = {} } = {}) {
  let index = 0;
  const inspection = { cancelled: 0, released: 0 };
  const reader = {
    async read() {
      if (index === chunks) return { done: true, value: undefined };
      const length = Math.floor((index + 1) * bytes / chunks) - Math.floor(index * bytes / chunks);
      index += 1;
      clock.advance((durationMs - 200) / chunks);
      return { done: false, value: new Uint8Array(length) };
    },
    async cancel() { inspection.cancelled += 1; },
    releaseLock() { inspection.released += 1; },
  };
  clock.advance(200); // Deliberate request/TTFB overhead, included by the engine.
  return {
    response: {
      ok: true,
      headers: new Headers({ 'Content-Type': 'application/octet-stream', ...headers }),
      body: {
        getReader() { return reader; },
        async cancel() { inspection.cancelled += 1; },
        locked: false,
      },
    },
    inspection,
  };
}

test('single-worker download uses the full shared wall-clock interval including response headers', async (context) => {
  const clock = clockFor(context);
  const requests = [];
  const resources = [];
  const samples = [];
  const fixtures = [
    { bytes: 1_000_000, durationMs: 1_000 },
    { bytes: 5_000_000, durationMs: 2_000 },
  ];
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const fixture = fixtures[requests.length];
    requests.push({ url, options });
    const resource = streamResponse(clock, fixture);
    resources.push(resource.inspection);
    return resource.response;
  });
  const controller = new AbortController();
  const result = await measureDownload({ ...serialTransfers,
    signal: controller.signal, maxRequests: 2, maxBytes: 6_000_000,
    targetMs: 20_000, onSample: sample => samples.push(sample),
  });
  assert.equal(result.bytes, 6_000_000);
  assert.equal(result.durationMs, 3_000);
  assert.equal(result.value, 16, 'the two serial transfers share a 3-second phase interval');
  assert.equal(result.requests, 2);
  assert.equal(result.streaming, true);
  assert.equal(result.shortMeasurement, false);
  assert.deepEqual(result.transfers.map(({ bytes, durationMs }) => ({ bytes, durationMs })), fixtures);
  assert.match(requests[0].url, /1mb\.bin\?/);
  assert.match(requests[1].url, /5mb\.bin\?/);
  assert.ok(samples.length >= 2);
  assert.ok(samples.every(sample => sample.bytes > 0 && sample.durationMs > 0));
  assert.equal(samples.at(-1).averageMbps, 16);
  assert.ok(requests.every(request => request.options.cache === 'no-store'));
  assert.ok(resources.every(resource => resource.released === 1));
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('download fallback still starts its clock before headers and labels streaming unavailable', async (context) => {
  const clock = clockFor(context);
  const samples = [];
  context.mock.method(globalThis, 'fetch', async () => {
    clock.advance(100);
    return {
      ok: true, headers: new Headers({ 'Content-Type': 'application/octet-stream' }), body: null,
      async arrayBuffer() { clock.advance(400); return new ArrayBuffer(1_000_000); },
    };
  });
  const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000, onSample: sample => samples.push(sample) });
  assert.equal(result.durationMs, 500);
  assert.equal(result.value, 16);
  assert.equal(result.streaming, false);
  assert.equal(samples.length, 1, 'no pretend continuous progress in the arrayBuffer fallback');
});

test('the final download sample reports completed requests even when the last chunk and EOF share a clock tick', async context => {
  const clock = clockFor(context);
  const samples = [];
  context.mock.method(globalThis, 'fetch', async () => streamResponse(clock, {
    bytes: 1_000_000, durationMs: 1000, chunks: 1,
  }).response);
  const result = await measureDownload({
    ...serialTransfers, maxBytes: 1_000_000, maxRequests: 1,
    onSample: sample => samples.push(sample),
  });
  assert.ok(samples.some(sample => sample.activeRequests === 1));
  const final = samples.at(-1);
  assert.equal(final.activeRequests, 0);
  assert.equal(final.requests, 1);
  assert.equal(final.bytes, result.bytes);
  assert.equal(final.durationMs, result.durationMs);
  assert.equal(final.averageMbps, result.value);
});

test('non-binary download responses fail visibly and cancel their bodies', async (context) => {
  const clock = clockFor(context);
  let fixture;
  let inspection;
  context.mock.method(globalThis, 'fetch', async () => {
    const resource = streamResponse(clock, fixture);
    inspection = resource.inspection;
    return resource.response;
  });
  for (const [headers, code] of [
    [{ 'Content-Type': 'text/html' }, 'INVALID_PAYLOAD'],
  ]) {
    fixture = { headers };
    await assert.rejects(measureDownload({ ...serialTransfers, maxBytes: 1_000_000 }), error => error.code === code);
    assert.equal(inspection.cancelled, 1);
  }
});

test('truncated and oversized payload bytes cannot become a completed download result', async (context) => {
  const clock = clockFor(context);
  let fixture;
  let inspection;
  context.mock.method(globalThis, 'fetch', async () => {
    const resource = streamResponse(clock, fixture);
    inspection = resource.inspection;
    return resource.response;
  });
  fixture = { bytes: 999_999 };
  await assert.rejects(measureDownload({ ...serialTransfers, maxBytes: 1_000_000 }), error => error.code === 'INCOMPLETE_DOWNLOAD');
  assert.equal(inspection.released, 1);
  fixture = { bytes: 1_000_001 };
  await assert.rejects(measureDownload({ ...serialTransfers, maxBytes: 1_000_000 }), error => error.code === 'INVALID_PAYLOAD');
  assert.equal(inspection.cancelled, 1);
  assert.equal(inspection.released, 1);
});

test('aborting while waiting for download headers aborts the fetch and prevents another request', async (context) => {
  let requests = 0;
  let requestSignal;
  context.mock.method(globalThis, 'fetch', (_url, { signal }) => {
    requests += 1;
    requestSignal = signal;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const parent = new AbortController();
  const pending = measureDownload({ ...serialTransfers, signal: parent.signal });
  await new Promise(resolve => setImmediate(resolve)); // Wait for the in-flight fetch, not merely its reservation.
  parent.abort(new DOMException('cancelled by test', 'AbortError'));
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(requestSignal.aborted, true);
  assert.equal(requests, 1);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('aborting during a download stream cancels and releases its reader', async (context) => {
  let markReadStarted;
  const reading = new Promise(resolve => { markReadStarted = resolve; });
  let cancelled = 0;
  let released = 0;
  let requests = 0;
  context.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    requests += 1;
    return {
      ok: true, headers: new Headers({ 'Content-Type': 'application/octet-stream' }),
      body: {
        getReader() {
          return {
            read() {
              markReadStarted();
              return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
            },
            async cancel() { cancelled += 1; },
            releaseLock() { released += 1; },
          };
        },
      },
    };
  });
  const parent = new AbortController();
  const pending = measureDownload({ ...serialTransfers, signal: parent.signal });
  await reading;
  parent.abort(new DOMException('cancelled by test', 'AbortError'));
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(cancelled, 1);
  assert.equal(released, 1);
  assert.equal(requests, 1);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('a queued download chunk returned after cancellation cannot publish progress or speed', async context => {
  let beganRead;
  let deliverQueuedChunk;
  const reading = new Promise(resolve => { beganRead = resolve; });
  let cancelled = 0;
  let released = 0;
  const progress = [];
  const samples = [];
  context.mock.method(globalThis, 'fetch', async () => ({
    ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/octet-stream' }),
    body: { getReader() { return {
      read() {
        beganRead();
        // The stream has already queued a chunk; it can resolve in the same
        // turn as an abort instead of rejecting read() itself.
        return new Promise(resolve => {
          deliverQueuedChunk = () => resolve({ done: false, value: new Uint8Array(250_000) });
        });
      },
      async cancel() { cancelled += 1; },
      releaseLock() { released += 1; },
    }; } },
  }));
  const parent = new AbortController();
  const pending = measureDownload({
    ...serialTransfers, signal: parent.signal, maxBytes: 1_000_000,
    onProgress: item => progress.push(item), onSample: item => samples.push(item),
  });
  await reading;
  parent.abort(new DOMException('Cancel before reading a queued chunk.', 'AbortError'));
  deliverQueuedChunk();
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(progress.length, 0);
  assert.equal(samples.length, 0);
  assert.equal(cancelled, 1);
  assert.equal(released, 1);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('download request timeouts reject rather than leaving an unresolved fetch', async (context) => {
  context.mock.method(globalThis, 'fetch', (_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  await assert.rejects(measureDownload({ ...serialTransfers, timeoutMs: 15 }), error => error.code === 'TIMEOUT');
});

test('upload aggregate uses acknowledged bytes and includes each response acknowledgement', async (context) => {
  const clock = clockFor(context);
  const requests = [];
  const samples = [];
  const durations = [1_000, 500];
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    const duration = durations[requests.length];
    requests.push(options);
    clock.advance(duration / 5);
    return {
      ok: true, body: null,
      async text() {
        clock.advance(duration * 4 / 5);
        return JSON.stringify({ status: 'ok', receivedBytes: options.body.size });
      },
    };
  });
  const result = await measureUpload({ ...serialTransfers,
    payload: new Blob([new Uint8Array(4_000_000)]), maxBytes: 450_000,
    maxRequests: 2, onSample: sample => samples.push(sample),
  });
  assert.deepEqual(requests.map(request => request.body.size), [250_000, 200_000]);
  assert.equal(result.bytes, 450_000);
  assert.equal(result.durationMs, 1_500);
  assert.equal(result.value, 2.4);
  assert.equal(samples.length, 2);
  assert.equal(samples.at(-1).averageMbps, 2.4);
  assert.ok(requests.every(request => request.method === 'POST' && request.cache === 'no-store'));
});

test('upload emits no progress until the server acknowledges its received byte count', async (context) => {
  const clock = clockFor(context);
  const samples = [];
  let finishAcknowledgement;
  let beganAcknowledgement;
  const waiting = new Promise(resolve => { beganAcknowledgement = resolve; });
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    clock.advance(100);
    return {
      ok: true, body: null,
      text() {
        beganAcknowledgement();
        return new Promise(resolve => {
          finishAcknowledgement = () => {
            clock.advance(100);
            resolve(JSON.stringify({ status: 'ok', receivedBytes: options.body.size }));
          };
        });
      },
    };
  });
  const pending = measureUpload({ ...serialTransfers,
    payload: new Blob([new Uint8Array(250_000)]), maxBytes: 250_000,
    onSample: sample => samples.push(sample),
  });
  await waiting;
  assert.equal(samples.length, 0);
  finishAcknowledgement();
  const result = await pending;
  assert.equal(samples.length, 1);
  assert.equal(result.value, 10);
});

test('upload byte mismatches and malformed acknowledgements fail without a sample', async (context) => {
  const clock = clockFor(context);
  let acknowledgement;
  const samples = [];
  context.mock.method(globalThis, 'fetch', async () => {
    clock.advance(100);
    return { ok: true, body: null, async text() { clock.advance(100); return acknowledgement; } };
  });
  for (const [text, code] of [
    [JSON.stringify({ status: 'ok', receivedBytes: 249_999 }), 'UPLOAD_MISMATCH'],
    ['not JSON', 'INVALID_RESPONSE'],
  ]) {
    acknowledgement = text;
    await assert.rejects(measureUpload({ ...serialTransfers,
      payload: new Blob([new Uint8Array(250_000)]), maxBytes: 250_000,
      onSample: sample => samples.push(sample),
    }), error => error.code === code);
  }
  assert.equal(samples.length, 0);
});

test('upload cancellation reaches the in-flight fetch and stops the transfer loop', async (context) => {
  let requests = 0;
  context.mock.method(globalThis, 'fetch', (_url, { signal }) => {
    requests += 1;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const parent = new AbortController();
  const pending = measureUpload({ ...serialTransfers, payload: new Blob([new Uint8Array(250_000)]), signal: parent.signal });
  await new Promise(resolve => setImmediate(resolve));
  parent.abort(new DOMException('cancelled by test', 'AbortError'));
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(requests, 1);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('browser upload payloads contain random bytes and enforce the hard per-request cap', async () => {
  const payload = createUploadPayload(70_000);
  assert.equal(payload.size, 70_000);
  assert.equal(payload.type, 'application/octet-stream');
  const bytes = Buffer.from(await payload.arrayBuffer());
  assert.ok(deflateRawSync(bytes).length >= bytes.length * 0.99);
  for (const size of [0, -1, 4_000_001]) assert.throws(() => createUploadPayload(size), RangeError);
});


test('resilient download starts with a small pilot and uses smaller tasks on slow connections', async context => {
  const clock = clockFor(context);
  const calls = [];
  context.mock.method(globalThis, 'fetch', async url => {
    const bytes = Number(/(\d+)kb\.bin/.exec(url)?.[1]) * 1000;
    assert.ok(bytes > 0 && bytes <= 16000, url);
    calls.push(bytes);
    return streamResponse(clock, { bytes, durationMs: 8000 }).response;
  });
  const result = await measureDownload({ resilient:true, warmup:true, maxRequests:3, targetMs:12000, initialConcurrency:2, maxConcurrency:8 });
  assert.equal(calls[0], 16000);
  assert.equal(result.concurrencyPeak, 1);
  assert.equal(result.warmup.bytes, 16000);
  assert.equal(result.bytes, calls.slice(1).reduce((a,b)=>a+b,0));
  assert.equal(result.value, result.bytes * 8 / result.durationMs / 1000);
});
