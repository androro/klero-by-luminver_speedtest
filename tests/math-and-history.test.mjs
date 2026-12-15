import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import {
  median, calculateJitter, mbps, createRequestScope, sleep, cacheBust,
} from '../public/js/utils.js';
import { measurePing } from '../public/js/ping.js';
import {
  HISTORY_KEY, MAX_HISTORY, validateResult, loadHistory, saveResult, clearHistory, formatResultText,
} from '../public/js/results.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

function result(index = 0) {
  return {
    id: `fixture-${index}`,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    download: 24.4, upload: 4.2, ping: 30, jitter: 3,
    server: { name: 'Local development server', region: null, platform: 'local' },
    details: {
      download: { bytes: 3_050_000, durationMs: 1_000, requests: 3, streaming: true },
      upload: { bytes: 525_000, durationMs: 1_000, requests: 2 },
      pingSamples: [28, 30, 31], elapsedMs: 3_000, warmupDiscarded: true,
    },
    notes: [],
  };
}

test('Mbps uses decimal megabits and the complete measured duration', () => {
  assert.equal(mbps(1_000_000, 1_000), 8);
  assert.equal(mbps(5_000_000, 2_000), 20);
  assert.equal(mbps(10_000_000, 500), 160);
  assert.equal(mbps(0, 1_000), 0);
  // Unequal transfer durations must be weighted by time, not averaged as rates.
  assert.equal(mbps(2_000_000, 3_000), 16 / 3);
  for (const duration of [0, -1, NaN, Infinity]) {
    assert.throws(() => mbps(1_000_000, duration), RangeError);
  }
  for (const bytes of [-1, NaN, Infinity]) {
    assert.throws(() => mbps(bytes, 1_000), RangeError);
  }
});

test('median resists an outlier and does not reorder acquisition samples', () => {
  const samples = [30, 10, 2_000, 20, 40];
  assert.equal(median(samples), 30);
  assert.deepEqual(samples, [30, 10, 2_000, 20, 40]);
  assert.equal(median([40, 20, 10, 30]), 25);
  assert.throws(() => median([]), RangeError);
  assert.throws(() => median([10, NaN]), RangeError);
});

test('jitter is the mean absolute consecutive RTT difference, preserving order', () => {
  assert.equal(calculateJitter([10, 30, 20, 40]), 50 / 3);
  assert.equal(calculateJitter([25, 25, 25]), 0);
  assert.equal(calculateJitter([10, 50]), 40);
  assert.throws(() => calculateJitter([10]), RangeError);
  assert.throws(() => calculateJitter([10, Infinity]), RangeError);
});

test('ping discards its warm-up request and uses complete-response timings', async (context) => {
  const ticks = [0, 1_000, 1_000, 1_010, 1_010, 1_030, 1_030, 1_045];
  const requests = [];
  const observations = [];
  context.mock.method(performance, 'now', () => ticks.shift());
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return { ok: true, text: async () => '{"status":"ok"}', body: null };
  });
  const result = await measurePing({ sampleCount: 3, intervalMs: 0, onSample: sample => observations.push(sample) });
  assert.equal(result.value, 15);
  assert.deepEqual(result.samples, [10, 20, 15]);
  assert.equal(result.warmupDiscarded, true);
  assert.equal(requests.length, 4);
  assert.equal(observations[0].warmup, true);
  assert.equal(observations[0].median, null);
  assert.equal(new Set(requests.map(request => request.url)).size, 4);
  for (const request of requests) {
    assert.equal(request.options.cache, 'no-store');
    assert.ok(request.options.signal instanceof AbortSignal);
  }
});

test('request cancellation propagates and detaches the parent abort listener', () => {
  const parent = new AbortController();
  const baseline = getEventListeners(parent.signal, 'abort').length;
  const scope = createRequestScope(parent.signal, 1_000);
  assert.equal(getEventListeners(parent.signal, 'abort').length, baseline + 1);
  parent.abort(new DOMException('test abort', 'AbortError'));
  assert.equal(scope.signal.aborted, true);
  assert.equal(scope.signal.reason.name, 'AbortError');
  scope.dispose();
  assert.equal(getEventListeners(parent.signal, 'abort').length, baseline);
});

test('disposing a request scope clears its timer before the deadline', async () => {
  const parent = new AbortController();
  const scope = createRequestScope(parent.signal, 15);
  scope.dispose();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(scope.signal.aborted, false);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
});

test('a request deadline aborts with a visible timeout reason', async () => {
  const scope = createRequestScope(undefined, 10);
  try {
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(scope.signal.aborted, true);
    assert.equal(scope.signal.reason.code, 'TIMEOUT');
  } finally {
    scope.dispose();
  }
});

test('cancelling the inter-sample delay rejects immediately and removes its listener', async () => {
  const controller = new AbortController();
  const pending = sleep(60_000, controller.signal);
  controller.abort(new DOMException('test abort', 'AbortError'));
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  assert.throws(() => sleep(1, controller.signal), error => error.name === 'AbortError');
});

test('each cache-busting URL is unique and existing query parameters survive', () => {
  const first = cacheBust('/api/ping?test=1');
  const second = cacheBust('/api/ping?test=1');
  assert.notEqual(first, second);
  assert.equal(new URL(first, 'https://example.test').searchParams.get('test'), '1');
  assert.ok(new URL(first, 'https://example.test').searchParams.has('request'));
});

test('history persists at most the 20 newest results and deduplicates one session', () => {
  const storage = new MemoryStorage();
  assert.deepEqual(loadHistory(storage), { items: [], warning: null });
  for (let index = 0; index < MAX_HISTORY + 5; index += 1) {
    assert.equal(saveResult(result(index), storage).warning, null);
  }
  const saved = loadHistory(storage);
  assert.equal(saved.items.length, 20);
  assert.equal(saved.items[0].id, 'fixture-24');
  assert.equal(saved.items.at(-1).id, 'fixture-5');
  saveResult(result(24), storage);
  assert.equal(loadHistory(storage).items.length, 20);
  assert.equal(loadHistory(storage).items.filter(item => item.id === 'fixture-24').length, 1);
  assert.deepEqual(clearHistory(storage), { items: [], warning: null });
  assert.equal(storage.getItem(HISTORY_KEY), null);
});

test('history rejects incomplete or non-finite metrics without saving them', () => {
  const storage = new MemoryStorage();
  for (const bad of [
    { ...result(), upload: null },
    { ...result(), download: Infinity },
    { ...result(), ping: -1 },
    { ...result(), jitter: '3' },
    { ...result(), timestamp: 'invalid date' },
    { ...result(), id: '' },
  ]) {
    assert.equal(validateResult(bad), null);
    assert.equal(saveResult(bad, storage).items.length, 0);
    assert.ok(saveResult(bad, storage).warning);
  }
  assert.equal(storage.getItem(HISTORY_KEY), null);
});

test('history sanitizes unknown fields and does not persist public IP information', () => {
  const storage = new MemoryStorage();
  const source = {
    ...result(),
    client: { ip: '1.1.1.1', isp: 'fixture provider' },
    publicIp: '8.8.8.8',
    env: { secret: 'must-not-save' },
  };
  source.details.upload.privatePayload = 'must-not-save';
  const clean = validateResult(source);
  assert.equal(clean.client, undefined);
  assert.equal(clean.publicIp, undefined);
  assert.equal(clean.env, undefined);
  assert.equal(clean.details.upload.privatePayload, undefined);
  saveResult(source, storage);
  assert.doesNotMatch(storage.getItem(HISTORY_KEY), /1\.1\.1\.1|8\.8\.8\.8|must-not-save/);
});

test('corrupt storage and browser storage errors remain recoverable', () => {
  const storage = new MemoryStorage();
  storage.setItem(HISTORY_KEY, '{broken JSON');
  assert.deepEqual(loadHistory(storage).items, []);
  assert.ok(loadHistory(storage).warning);
  storage.setItem(HISTORY_KEY, JSON.stringify([result(0), { ...result(1), ping: null }]));
  assert.equal(loadHistory(storage).items.length, 1);
  assert.ok(loadHistory(storage).warning);
  const blocked = {
    getItem() { throw new Error('Storage access blocked'); },
    setItem() { throw new Error('Storage quota exceeded'); },
    removeItem() { throw new Error('Storage access blocked'); },
  };
  assert.ok(loadHistory(blocked).warning);
  const unsaved = saveResult(result(), blocked);
  assert.equal(unsaved.items.length, 1, 'the completed result remains available in memory for copying');
  assert.ok(unsaved.warning);
  assert.ok(clearHistory(blocked).warning);
});

test('copy text includes real metrics and the HTTP measurement limitations', () => {
  const text = formatResultText(result());
  assert.match(text, /KLERO by LuminVer/);
  assert.match(text, /Download: 24,40 Mbps/);
  assert.match(text, /Upload: 4,20 Mbps/);
  assert.match(text, /Ping HTTP \(median\): 30,00 ms/);
  assert.match(text, /Jitter HTTP.*3,00 ms/);
  assert.match(text, /bukan kapasitas absolut/);
  assert.doesNotMatch(text, /packet loss|1\.1\.1\.1/);
});
