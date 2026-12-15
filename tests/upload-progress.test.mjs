import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';
import { measureUpload } from '../public/js/upload.js';

function fixture(t) {
  let now = 0;
  const calls = [];
  const clock = at => { assert.ok(at >= now); now = at; };
  t.mock.method(performance, 'now', () => now);
  class XHR extends EventTarget {
    upload = new EventTarget();
    readyState = 0;
    status = 0;
    responseText = '';
    aborted = false;
    open(method, url, async) {
      assert.equal(method, 'POST'); assert.equal(async, true);
      this.url = url;
      this.responseURL = new URL(url, 'https://example.test/').href;
    }
    setRequestHeader(name, value) { assert.equal(name, 'Content-Type'); assert.equal(value, 'application/octet-stream'); }
    getResponseHeader() { return null; }
    send(body) { this.body = body; calls.push(this); }
    emitProgress(at, loaded) {
      clock(at);
      const event = new Event('progress');
      Object.defineProperty(event, 'loaded', { value: loaded });
      this.upload.dispatchEvent(event);
    }
    ack(at, data = { status: 'ok', receivedBytes: this.body.size }) {
      clock(at); this.status = 200; this.readyState = 2;
      this.dispatchEvent(new Event('readystatechange'));
      this.readyState = 4; this.responseText = JSON.stringify(data);
      this.dispatchEvent(new Event('load'));
    }
    abort() { this.aborted = true; this.dispatchEvent(new Event('abort')); }
  }
  const previousXHR = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest');
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, value: XHR });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://example.test/' } });
  t.after(() => {
    for (const [key, old] of [['XMLHttpRequest', previousXHR], ['location', previousLocation]]) {
      if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key];
    }
  });
  return { calls, async waitFor(n) {
    for (let i = 0; i < 100 && calls.length < n; i++) await setImmediate();
    assert.ok(calls.length >= n, `expected ${n} XHR calls; got ${calls.length}`);
  } };
}
const options = {
  payload: new Blob([new Uint8Array(4_000_000)]), warmup: false,
  maxBytes: 500_000, maxRequests: 2, initialConcurrency: 2, maxConcurrency: 2, adaptive: false,
};

test('XHR live samples precede ACK, aggregate concurrent counters and never double count', async t => {
  const { calls, waitFor } = fixture(t);
  const samples = [];
  const resultPromise = measureUpload({ ...options, onSample: s => samples.push(s) });
  await waitFor(2);
  calls[0].emitProgress(100, 50_000);
  calls[1].emitProgress(200, 100_000);
  calls[0].emitProgress(300, 150_000);
  assert.deepEqual(samples.map(s => s.bytes), [50_000, 150_000, 250_000]);
  assert.ok(samples.every(s => s.confirmedBytes === 0 && s.byteBasis === 'browser-progress'));
  calls[0].emitProgress(400, 100_000); // regressive
  calls[1].emitProgress(500, 250_001); // invalid
  assert.equal(samples.length, 3);
  calls[0].emitProgress(600, 250_000);
  calls[0].ack(700);
  await setImmediate();
  assert.equal(samples.at(-1).bytes, 350_000);
  assert.equal(samples.at(-1).confirmedBytes, 250_000);
  calls[1].emitProgress(800, 250_000);
  calls[1].ack(1000);
  const result = await resultPromise;
  assert.equal(result.liveProgress, true);
  assert.equal(result.bytes, 500_000);
  assert.equal(result.durationMs, 1000);
  assert.equal(result.value, 4);
  assert.equal(samples.at(-1).byteBasis, 'server-ack');
  assert.equal(samples.at(-1).final, true);
  assert.equal(samples.at(-1).bytes, samples.at(-1).confirmedBytes);
  assert.equal(samples.at(-1).mbps, result.value);
  assert.ok(samples.every(s => s.bytes <= 500_000));
  assert.ok(samples.every((s, i) => !i || s.bytes >= samples[i - 1].bytes));
  for (const call of calls) assert.equal(getEventListeners(call.upload, 'progress').length, 0);
});

test('warm-up XHR progress is never included in live or final samples', async t => {
  const { calls, waitFor } = fixture(t);
  const samples = [];
  const pending = measureUpload({ ...options, warmup: true, maxBytes: 5_000_000, maxRequests: 2,
    onSample: s => samples.push(s) });
  await waitFor(1);
  calls[0].emitProgress(100, 1_000_000);
  assert.equal(samples.length, 0);
  calls[0].ack(200);
  await waitFor(2);
  calls[1].emitProgress(300, 100_000);
  assert.equal(samples[0].bytes, 100_000);
  assert.equal(samples[0].durationMs, 100);
  calls[1].ack(700);
  const result = await pending;
  assert.equal(result.bytes, 4_000_000);
  assert.equal(result.warmup.bytes, 1_000_000);
  assert.equal(result.totalTransferredBytes, 5_000_000);
  assert.equal(result.durationMs, 500);
});

test('XHR progress without valid server ACK cannot become a result; all siblings are aborted', async t => {
  const { calls, waitFor } = fixture(t);
  const samples = [];
  const pending = measureUpload({ ...options, onSample: s => samples.push(s) });
  await waitFor(2);
  calls[0].emitProgress(100, 250_000);
  calls[0].ack(200, { status: 'ok', receivedBytes: 5 });
  await assert.rejects(pending, { code: 'UPLOAD_MISMATCH' });
  assert.equal(calls[1].aborted, true);
  const n = samples.length;
  calls[1].emitProgress(300, 200_000);
  assert.equal(samples.length, n);
  assert.equal(samples.some(s => s.final), false);
});

test('cancel aborts all XHRs and removes listeners without late progress', async t => {
  const { calls, waitFor } = fixture(t);
  const parent = new AbortController();
  const samples = [];
  const pending = measureUpload({ ...options, signal: parent.signal, onSample: s => samples.push(s) });
  await waitFor(2);
  calls[0].emitProgress(100, 200_000);
  parent.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(calls.every(call => call.aborted));
  assert.ok(calls.every(call => getEventListeners(call.upload, 'progress').length === 0));
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
  calls[0].emitProgress(200, 250_000);
  assert.equal(samples.length, 1);
});

test('XHR without progress events remains ACK-only, not simulated', async t => {
  const { calls, waitFor } = fixture(t);
  const samples = [];
  const pending = measureUpload({ ...options, onSample: s => samples.push(s) });
  await waitFor(2);
  assert.equal(samples.length, 0);
  calls[0].ack(1000);
  await setImmediate();
  calls[1].ack(1500);
  const result = await pending;
  assert.equal(result.liveProgress, false);
  assert.ok(samples.every(s => s.byteBasis === 'server-ack' && s.confirmedBytes === s.bytes));
  assert.equal(samples.at(-1).mbps, result.value);
});

test('XHR timeout aborts the outstanding request and cleans progress listener', async t => {
  const { calls, waitFor } = fixture(t);
  const pending = measureUpload({ ...options, timeoutMs: 20 });
  await waitFor(2);
  await assert.rejects(pending, { code: 'TIMEOUT' });
  assert.ok(calls.every(call => call.aborted));
  assert.ok(calls.every(call => getEventListeners(call.upload, 'progress').length === 0));
});

test('XHR rejects a redirected response and never accepts its ACK', async t => {
  const { calls, waitFor } = fixture(t);
  const pending = measureUpload(options);
  await waitFor(2);
  calls[0].responseURL = 'https://example.test/redirected';
  calls[0].ack(100);
  await assert.rejects(pending, { code: 'INVALID_RESPONSE' });
  assert.equal(calls[1].aborted, true);
});


test('XHR progress renews the idle timer without changing the final ACK basis', async t => {
  const { calls, waitFor } = fixture(t);
  const pending = measureUpload({ ...options, maxRequests:1, initialConcurrency:1, maxConcurrency:1, timeoutMs:200 });
  await waitFor(1);
  for(let i=1;i<=5;i++) { await delay(70); calls[0].emitProgress(i*100, i*40000); }
  calls[0].ack(600);
  const result = await pending;
  assert.equal(result.bytes,250000);
  assert.equal(result.durationMs,600);
  assert.equal(calls[0].aborted,false);
});
