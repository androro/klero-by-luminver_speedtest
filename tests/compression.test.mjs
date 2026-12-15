import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import { measureDownload } from '../public/js/download.js';

// Keep the legacy integrity fixtures serial; parallel scheduling is tested separately.
const serialTransfers = { warmup: false, initialConcurrency: 1, maxConcurrency: 1, adaptive: false };


// The controlled streams and timing entries here are test fixtures only. Real
// gzip/Brotli HTTP transfers are exercised separately in the native-HTTP suite.
const ORIGIN = 'https://klero.test';

function setGlobal(context, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

function clockFor(context) {
  let elapsed = 0;
  context.mock.method(performance, 'now', () => elapsed);
  return { advance(ms) { elapsed += ms; }, get elapsed() { return elapsed; } };
}

function noResourceTiming(context, observer = undefined) {
  setGlobal(context, 'PerformanceObserver', observer);
  context.mock.method(performance, 'getEntriesByName', () => []);
  setGlobal(context, 'location', new URL(ORIGIN));
}

function timingHarness(context) {
  const observers = [];
  const timeline = [];
  class Observer {
    static supportedEntryTypes = ['resource'];
    constructor(callback) {
      this.callback = callback;
      this.active = false;
      this.records = [];
      this.disconnections = 0;
      observers.push(this);
    }
    observe(options) { this.active = true; this.options = options; }
    takeRecords() { return this.records.splice(0); }
    disconnect() { this.active = false; this.disconnections += 1; this.records.length = 0; }
  }
  setGlobal(context, 'PerformanceObserver', Observer);
  setGlobal(context, 'location', new URL(ORIGIN));
  context.mock.method(performance, 'getEntriesByName', (name, type) =>
    timeline.filter(entry => entry.name === name && (!type || entry.entryType === type)));
  return {
    observers,
    publish(entry, { deliver = true, buffered = true } = {}) {
      if (buffered) timeline.push(entry);
      for (const observer of observers.filter(item => item.active)) {
        observer.records.push(entry);
        if (deliver) observer.callback({ getEntries: () => observer.takeRecords() }, observer);
      }
    },
  };
}

function resourceEntry(url, { decodedBytes = 1_000_000, encodedBytes = 200_000, startTime = 0, responseEnd = 1000 } = {}) {
  return {
    entryType: 'resource', initiatorType: 'fetch', name: new URL(url, ORIGIN).href,
    startTime, responseEnd, duration: responseEnd - startTime,
    encodedBodySize: encodedBytes, decodedBodySize: decodedBytes,
    transferSize: encodedBytes + 300, deliveryType: '', workerStart: 0, responseStatus: 200,
  };
}

function responseFor(clock, url, { decodedBytes = 1_000_000, durationMs = 1000, encoding = 'gzip', contentLength, onChunk, onEnd } = {}) {
  let index = 0;
  const inspection = { cancelled: 0, released: 0, decodedBytes: 0 };
  const headers = new Headers({ 'Content-Type': 'application/octet-stream' });
  if (encoding) headers.set('Content-Encoding', encoding);
  if (contentLength !== undefined) headers.set('Content-Length', String(contentLength));
  clock.advance(100); // Actual request setup/headers interval in this controlled clock.
  return {
    inspection,
    response: {
      ok: true, status: 200, url: new URL(url, ORIGIN).href, headers,
      body: {
        locked: false,
        getReader() {
          return {
            async read() {
              if (index === 4) { onEnd?.(); return { done: true }; }
              const length = Math.floor((index + 1) * decodedBytes / 4) - Math.floor(index * decodedBytes / 4);
              index += 1;
              inspection.decodedBytes += length;
              clock.advance((durationMs - 100) / 4);
              onChunk?.(index);
              return { done: false, value: new Uint8Array(length) };
            },
            async cancel() { inspection.cancelled += 1; },
            releaseLock() { inspection.released += 1; },
          };
        },
        async cancel() { inspection.cancelled += 1; },
      },
    },
  };
}

test('gzip and Brotli use encoded Content-Length after decoded payload integrity is verified', async context => {
  noResourceTiming(context);
  const clock = clockFor(context);
  let encoding;
  const samples = [];
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, {
    encoding, contentLength: 200_000,
    onChunk: () => assert.equal(samples.length, 0, 'decoded chunks must not become fabricated encoded-byte speed points'),
  }).response);
  for (encoding of ['gzip', 'br']) {
    samples.length = 0;
    const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000, onSample: sample => samples.push(sample) });
    assert.equal(result.value, 1.6);
    assert.equal(result.bytes, 200_000);
    assert.equal(result.encodedBytes, 200_000);
    assert.equal(result.decodedBytes, 1_000_000);
    assert.equal(result.byteBasis, 'encoded-body');
    assert.equal(result.compressionDetected, true);
    assert.equal(result.transfers[0].byteSource, 'content-length');
    assert.equal(result.transfers[0].contentEncoding, encoding);
    assert.equal(result.transfers[0].decodedBytes, 1_000_000);
    assert.equal(result.durationMs, 1000);
    assert.equal(samples.length, 1);
    assert.equal(samples[0].mbps, 1.6);
    assert.equal(samples[0].byteBasis, 'encoded-body');
  }
});

test('encoded data larger than decoded random payload is counted without clamping', async context => {
  noResourceTiming(context);
  const clock = clockFor(context);
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, { contentLength: 1_000_328 }).response);
  const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
  assert.equal(result.bytes, 1_000_328);
  assert.equal(result.decodedBytes, 1_000_000);
  assert.equal(result.value, 1_000_328 * 8 / 1_000_000);
  assert.equal(result.requests, 1);
});

test('download budget follows decoded payload bytes even when responses compress heavily', async context => {
  noResourceTiming(context);
  const clock = clockFor(context);
  const calls = [];
  context.mock.method(globalThis, 'fetch', async url => {
    const index = calls.length;
    calls.push(url);
    assert.ok(index < 2, 'a tiny encoded body must not cause extra logical-payload requests');
    return responseFor(clock, url, {
      decodedBytes: index === 0 ? 1_000_000 : 5_000_000,
      durationMs: index === 0 ? 1000 : 2000,
      contentLength: index === 0 ? 1000 : 5000,
    }).response;
  });
  const result = await measureDownload({ ...serialTransfers, maxBytes: 6_000_000, targetMs: 30_000 });
  assert.equal(calls.length, 2);
  assert.match(calls[0], /1mb\.bin\?/);
  assert.match(calls[1], /5mb\.bin\?/);
  assert.equal(result.decodedBytes, 6_000_000);
  assert.equal(result.encodedBytes, 6000);
  assert.equal(result.bytes, 6000);
  assert.equal(result.value, 0.016);
  assert.equal(result.stopReason, 'data-budget');
});

test('missing compressed-size metadata rebases every transfer to one decoded application-byte basis', async context => {
  noResourceTiming(context);
  const clock = clockFor(context);
  const fixtures = [
    { decodedBytes: 1_000_000, durationMs: 1000, encoding: 'gzip', contentLength: 200_000 },
    { decodedBytes: 5_000_000, durationMs: 2000, encoding: 'br' },
    { decodedBytes: 10_000_000, durationMs: 1500, encoding: 'identity', contentLength: 10_000_000 },
  ];
  let calls = 0;
  const samples = [];
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, fixtures[calls++]).response);
  const result = await measureDownload({ ...serialTransfers,
    maxBytes: 16_000_000, maxRequests: 3, targetMs: 30_000, onSample: sample => samples.push(sample),
  });
  assert.equal(calls, 3);
  assert.equal(result.byteBasis, 'decoded-body');
  assert.equal(result.bytes, 16_000_000);
  assert.equal(result.decodedBytes, 16_000_000);
  assert.equal(result.encodedBytes, null);
  assert.equal(result.durationMs, 4500);
  assert.equal(result.value, 16_000_000 * 8 / 4_500_000);
  assert.deepEqual(result.transfers.map(item => item.bytes), [1_000_000, 5_000_000, 10_000_000]);
  assert.deepEqual(result.transfers.map(item => item.encodedBytes), [200_000, null, 10_000_000]);
  assert.equal(result.transfers[1].byteSource, 'decoded-fallback');
  const resets = samples.filter(sample => sample.resetPhase === true);
  assert.equal(resets.length, 1, 'the graph must clear stale encoded-basis points exactly once');
  assert.equal(resets[0].byteBasis, 'decoded-body');
  assert.equal(resets[0].bytes, 6_000_000);
  assert.ok(samples.filter(sample => sample.requests >= 2).every(sample => sample.byteBasis === 'decoded-body'));
  assert.equal(samples.at(-1).averageMbps, result.value);
});

test('invalid Content-Length values cannot masquerade as verified compressed byte counts', async context => {
  noResourceTiming(context);
  const clock = clockFor(context);
  let contentLength;
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, { contentLength }).response);
  for (contentLength of ['0', '-1', '1e6', '1.5', '1,000,000', 'NaN', '9007199254740992']) {
    const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
    assert.equal(result.byteBasis, 'decoded-body', `invalid length ${contentLength}`);
    assert.equal(result.encodedBytes, null);
    assert.equal(result.bytes, 1_000_000);
    assert.equal(result.transfers[0].byteSource, 'decoded-fallback');
  }
});

test('compressed payloads must still decode to the exact expected size', async context => {
  noResourceTiming(context);
  const clock = clockFor(context);
  let decodedBytes;
  const samples = [];
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, { decodedBytes, contentLength: 200_000 }).response);
  for (const [size, code] of [[999_999, 'INCOMPLETE_DOWNLOAD'], [1_000_001, 'INVALID_PAYLOAD']]) {
    decodedBytes = size;
    await assert.rejects(measureDownload({ ...serialTransfers, maxBytes: 1_000_000, onSample: sample => samples.push(sample) }), error => error.code === code);
  }
  assert.equal(samples.length, 0);
});

test('a late Resource Timing entry wins over Content-Length and metadata wait is outside transfer timing', async context => {
  const timing = timingHarness(context);
  const clock = clockFor(context);
  context.mock.method(globalThis, 'fetch', async url => {
    assert.ok(timing.observers.some(observer => observer.active), 'observe before fetch to avoid dropped entries');
    return responseFor(clock, url, {
      contentLength: 800_000,
      onEnd() {
        setTimeout(() => {
          clock.advance(5000); // Deliberately large metadata delay, not a network transfer.
          timing.publish(resourceEntry(url, { encodedBytes: 200_000 }));
        }, 5);
      },
    }).response;
  });
  const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
  assert.equal(result.bytes, 200_000);
  assert.equal(result.durationMs, 1000);
  assert.equal(result.value, 1.6);
  assert.equal(result.transfers[0].byteSource, 'resource-timing');
  assert.ok(timing.observers.every(observer => !observer.active));
});

test('observer records work even when the global resource-timing buffer has no matching entry', async context => {
  const timing = timingHarness(context);
  const clock = clockFor(context);
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, {
    onEnd() { timing.publish(resourceEntry(url, { encodedBytes: 300_000 }), { deliver: false, buffered: false }); },
  }).response);
  const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
  assert.equal(result.bytes, 300_000);
  assert.equal(result.transfers[0].byteSource, 'resource-timing');
  assert.ok(timing.observers.every(observer => !observer.active));
});

test('Resource Timing entries from a different cache-busting URL are ignored', async context => {
  const timing = timingHarness(context);
  const clock = clockFor(context);
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, {
    contentLength: 250_000,
    onEnd() { timing.publish(resourceEntry('/assets/payloads/1mb.bin?request=unrelated', { encodedBytes: 1 })); },
  }).response);
  const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
  assert.equal(result.bytes, 250_000);
  assert.equal(result.transfers[0].byteSource, 'content-length');
});

test('browser-local cached bodies fail with cleanup while CDN HIT payloads remain measurable', async context => {
  const timing = timingHarness(context);
  const clock = clockFor(context);
  const parent = new AbortController();
  let transferSize = 0;
  let inspection;
  const samples = [];
  context.mock.method(globalThis, 'fetch', async url => {
    const fixture = responseFor(clock, url, {
      contentLength: 250_000,
      onEnd() { timing.publish({ ...resourceEntry(url), transferSize }); },
    });
    fixture.response.headers.set('x-vercel-cache', 'HIT');
    inspection = fixture.inspection;
    return fixture.response;
  });

  await assert.rejects(measureDownload({ ...serialTransfers,
    signal: parent.signal, maxBytes: 1_000_000, onSample: sample => samples.push(sample),
  }), error => error.code === 'CACHED_PAYLOAD');
  assert.equal(samples.length, 0);
  assert.equal(inspection.released, 1);
  assert.ok(timing.observers.every(observer => !observer.active));
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);

  transferSize = 200_300;
  const result = await measureDownload({ ...serialTransfers, signal: parent.signal, maxBytes: 1_000_000 });
  assert.equal(result.bytes, 200_000);
  assert.equal(result.value, 1.6);
  assert.equal(result.transfers[0].byteSource, 'resource-timing');
  assert.equal(inspection.released, 1);
  assert.ok(timing.observers.every(observer => !observer.active));
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('Resource Timing with a mismatched decoded body size yields to valid Content-Length', async context => {
  const timing = timingHarness(context);
  const clock = clockFor(context);
  let decodedBytes;
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, {
    contentLength: 250_000,
    onEnd() { timing.publish(resourceEntry(url, { decodedBytes, encodedBytes: 1 })); },
  }).response);
  for (decodedBytes of [999_999, 1_000_001, -1, Number.NaN]) {
    const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
    assert.equal(result.bytes, 250_000);
    assert.equal(result.decodedBytes, 1_000_000);
    assert.equal(result.transfers[0].byteSource, 'content-length');
    assert.ok(timing.observers.every(observer => !observer.active));
  }
});

test('an unavailable PerformanceObserver implementation does not block compressed download', async context => {
  noResourceTiming(context, class Observer {
    static supportedEntryTypes = ['resource'];
    constructor() { throw new Error('Performance observation is unavailable.'); }
  });
  const clock = clockFor(context);
  context.mock.method(globalThis, 'fetch', async url => responseFor(clock, url, { contentLength: 200_000 }).response);
  const result = await measureDownload({ ...serialTransfers, maxBytes: 1_000_000 });
  assert.equal(result.bytes, 200_000);
  assert.equal(result.transfers[0].byteSource, 'content-length');
});

test('cancelling during Resource Timing collection disconnects the observer and clears its deadline', async context => {
  const { observeResourceTiming } = await import('../public/js/resource-timing.js');
  const timing = timingHarness(context);
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const activeTimers = new Set();
  context.mock.method(globalThis, 'setTimeout', (callback, ms, ...args) => {
    const handle = realSetTimeout(() => { activeTimers.delete(handle); callback(...args); }, ms);
    activeTimers.add(handle);
    return handle;
  });
  context.mock.method(globalThis, 'clearTimeout', handle => { activeTimers.delete(handle); return realClearTimeout(handle); });
  const parent = new AbortController();
  const tracker = observeResourceTiming(`${ORIGIN}/assets/payloads/1mb.bin?request=cancel`);
  const pending = tracker.finish(parent.signal, { waitMs: 1000 });
  parent.abort(new DOMException('cancelled while collecting timing', 'AbortError'));
  try { await assert.rejects(pending, error => error.name === 'AbortError'); }
  finally { tracker.dispose(); }
  assert.ok(timing.observers.every(observer => !observer.active));
  assert.equal(activeTimers.size, 0);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('Resource Timing collection has a bounded missing-entry fallback and clean lifecycle', async context => {
  const { observeResourceTiming } = await import('../public/js/resource-timing.js');
  const timing = timingHarness(context);
  const parent = new AbortController();
  const tracker = observeResourceTiming(`${ORIGIN}/assets/payloads/1mb.bin?request=missing`);
  let entry;
  try { entry = await tracker.finish(parent.signal, { waitMs: 5 }); }
  finally { tracker.dispose(); }
  assert.ok(entry === null || entry === undefined);
  assert.ok(timing.observers.every(observer => !observer.active));
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});
