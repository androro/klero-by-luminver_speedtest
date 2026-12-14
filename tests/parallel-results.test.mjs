import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HISTORY_KEY, MAX_HISTORY, PARALLEL_METHOD, validateResult,
  saveResult, loadHistory, formatResultText, formatDiagnosticsJSON,
} from '../public/js/results.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

function transfer(phase, index, startMs, durationMs = 1000) {
  const data = {
    requestId: index, bytes: phase === 'download' ? 600_000 : 1_000_000,
    startMs, endMs: startMs + durationMs, durationMs, headersMs: 100, status: 200,
  };
  return phase === 'download' ? {
    ...data, decodedBytes: 1_000_000, encodedBytes: 600_000,
    contentEncoding: 'gzip', byteSource: 'resource-timing', bodyMs: durationMs - 100,
  } : { ...data, responseBodyMs: durationMs - 100, serverReadMs: 25 };
}

function resultFixture(index = 0, { downloadRequests = 2, uploadRequests = 2 } = {}) {
  const result = {
    id: `parallel-fixture-${index}`,
    timestamp: new Date(Date.UTC(2026, 11, 14, 12, 0, index)).toISOString(),
    download: 0, upload: 0, ping: 20, jitter: 2,
    server: { name: 'Local test fixture', platform: 'local', region: null },
    notes: [],
    details: { method: PARALLEL_METHOD, pingSamples: [18, 20, 22], warmupDiscarded: true, elapsedMs: 5000 },
  };
  for (const [phase, requests] of [['download', downloadRequests], ['upload', uploadRequests]]) {
    const parallel = Math.min(requests, 4);
    const transfers = Array.from({ length: requests }, (_, i) => transfer(phase, i + 1, Math.floor(i / parallel) * 1000));
    const warmupTransfer = transfer(phase, 0, 0, 500);
    const bytes = transfers.reduce((sum, row) => sum + row.bytes, 0);
    const durationMs = Math.ceil(requests / parallel) * 1000;
    result.details[phase] = {
      bytes, durationMs, requests, transfers,
      ...(phase === 'download' ? {
        decodedBytes: requests * 1_000_000, encodedBytes: bytes, byteBasis: 'encoded-body',
        compressionDetected: true, streaming: true,
      } : {}),
      timingBasis: 'phase-wall-clock', concurrencyPeak: parallel,
      concurrencyTimeline: [{ atMs: 0, concurrency: parallel, reason: 'initial' }],
      requestDurationSumMs: requests * 1000, stopReason: 'data-budget', shortMeasurement: durationMs < 3000,
      totalTransferredBytes: (requests + 1) * 1_000_000,
      warmup: { bytes: 1_000_000, durationMs: 500, requests: 1, excluded: true, transfers: [warmupTransfer] },
    };
    result[phase] = bytes * 8 / durationMs / 1000;
  }
  return result;
}

test('parallel history preserves one shared interval, overlapping requests, and separately excluded warm-up', () => {
  const source = resultFixture();
  const storage = new MemoryStorage();
  assert.equal(saveResult(source, storage).warning, null);
  const saved = loadHistory(storage).items[0];
  assert.equal(saved.details.method, PARALLEL_METHOD);
  assert.equal(saved.download, 9.6, 'two overlapping 600 kB HTTP bodies share one second');
  assert.equal(saved.details.download.durationMs, 1000);
  assert.equal(saved.details.download.requestDurationSumMs, 2000);
  assert.equal(saved.details.download.concurrencyPeak, 2);
  assert.equal(saved.details.download.warmup.bytes, 1_000_000, 'warm-up budget uses decoded payload bytes');
  assert.equal(saved.details.download.warmup.transfers[0].bytes, 600_000, 'warm-up request audit keeps its own encoded body size');
  assert.equal(saved.details.download.totalTransferredBytes, 3_000_000);
  assert.equal(saved.details.upload.transfers[1].serverReadMs, 25);
  assert.equal(saved.details.upload.warmup.excluded, true);
});

test('parallel copies explain aggregate time, concurrency, warm-up, and the meaning of simultaneous requests', () => {
  const text = formatResultText(validateResult(resultFixture()));
  assert.match(text, /Download: 9,60 Mbps/);
  assert.match(text, /request HTTP paralel adaptif/);
  assert.match(text, /satu interval bersama/);
  assert.match(text, /Warm-up tidak masuk hasil/);
  assert.match(text, /puncak 2 request bersamaan/);
  assert.match(text, /Pemanasan: 1 MB/);
  assert.match(text, /bukan jumlah koneksi TCP/);
  assert.doesNotMatch(text, /transfer HTTP berurutan/);
});

test('diagnostic JSON and persisted history strip request URLs, payload, client IP, and arbitrary nested fields', () => {
  const source = resultFixture();
  source.client = { ip: '1.1.1.1' };
  source.details.download.transfers[0].url = 'https://secret.example?token=must-not-save';
  source.details.upload.transfers[0].payload = 'must-not-save';
  source.details.download.warmup.transfers[0].headers = { authorization: 'must-not-save' };
  source.details.upload.concurrencyTimeline[0].clientIp = '8.8.8.8';
  const storage = new MemoryStorage();
  assert.equal(saveResult(source, storage).warning, null);
  const json = formatDiagnosticsJSON(source);
  for (const text of [json, storage.getItem(HISTORY_KEY)]) {
    assert.doesNotMatch(text, /must-not-save|secret\.example|1\.1\.1\.1|8\.8\.8\.8|authorization/);
  }
  const diagnostics = JSON.parse(json);
  assert.equal(diagnostics.details.download.transfers.length, 2);
  assert.deepEqual(diagnostics.details.upload.concurrencyTimeline, [{ atMs: 0, concurrency: 2, reason: 'initial' }]);
});

test('corrupt aggregate or warm-up audit cannot be copied or saved as a v3 measurement', () => {
  const mutations = [
    value => { value.details.download.timingBasis = 'sum-request-durations'; },
    value => { value.download /= 2; },
    value => { value.details.download.requestDurationSumMs = 1000; },
    value => { value.details.download.transfers[0].startMs = 500; },
    value => { value.details.upload.transfers[0].headersMs = 2000; },
    value => { value.details.upload.transfers[0].serverReadMs = -1; },
    value => { value.details.upload.transfers[0].status = 500; },
    value => { value.details.upload.concurrencyPeak = 9; },
    value => { value.details.upload.concurrencyTimeline[0].concurrency = 9; },
    value => { value.details.download.totalTransferredBytes -= 1; },
    value => { value.details.download.warmup.excluded = false; },
    value => { value.details.download.warmup.bytes = 600_000; },
    value => { value.details.upload.warmup.transfers[0].durationMs = Infinity; },
    value => { value.details.upload.transfers[1].requestId = value.details.upload.transfers[0].requestId; },
    value => { delete value.details.upload; },
  ];
  for (const mutate of mutations) {
    const value = resultFixture();
    mutate(value);
    assert.equal(validateResult(value), null);
    assert.ok(saveResult(value, new MemoryStorage()).warning);
    assert.throws(() => formatDiagnosticsJSON(value), /tidak valid/);
  }
});

test('a deliberately skipped warm-up stays excluded and does not invent transferred bytes', () => {
  const source = resultFixture();
  for (const phase of ['download', 'upload']) {
    source.details[phase].warmup = { bytes: 0, durationMs: 0, requests: 0, excluded: true, reason: 'data-budget', transfers: [] };
    source.details[phase].totalTransferredBytes -= 1_000_000;
  }
  const saved = validateResult(source);
  assert.ok(saved);
  assert.equal(saved.details.download.warmup.reason, 'data-budget');
  assert.deepEqual(saved.details.upload.warmup.transfers, []);
  assert.equal(saved.details.upload.totalTransferredBytes, 2_000_000);
});

test('download fallback retains encoded warm-up diagnostics while measured phase uses only decoded bytes', () => {
  const source = resultFixture();
  const download = source.details.download;
  download.byteBasis = 'decoded-body';
  download.bytes = download.decodedBytes;
  download.encodedBytes = null;
  for (const row of download.transfers) row.bytes = row.decodedBytes;
  download.transfers[1].encodedBytes = null;
  download.transfers[1].byteSource = 'decoded-fallback';
  source.download = download.bytes * 8 / download.durationMs / 1000;
  const storage = new MemoryStorage();
  assert.equal(saveResult(source, storage).warning, null);
  const saved = loadHistory(storage).items[0];
  assert.equal(saved.details.download.bytes, 2_000_000);
  assert.equal(saved.details.download.warmup.transfers[0].bytes, 600_000);
  assert.equal(saved.details.download.warmup.bytes, 1_000_000);
  assert.match(formatResultText(saved), /Download \(throughput aplikasi\): 16,00 Mbps/);
  assert.match(formatResultText(saved), /setelah dekompresi/);
});

test('twenty full default-profile histories fit the bounded storage allowance without dropping per-request diagnostics', () => {
  const storage = new MemoryStorage();
  for (let i = 0; i < MAX_HISTORY + 1; i += 1) {
    const saved = saveResult(resultFixture(i, { downloadRequests: 63, uploadRequests: 79 }), storage);
    assert.equal(saved.warning, null);
  }
  const loaded = loadHistory(storage);
  assert.equal(loaded.warning, null);
  assert.equal(loaded.items.length, MAX_HISTORY);
  assert.equal(loaded.items[0].details.download.transfers.length, 63);
  assert.equal(loaded.items[0].details.upload.transfers.length, 79);
  assert.equal(loaded.items.at(-1).id, 'parallel-fixture-1');
  const raw = storage.getItem(HISTORY_KEY);
  assert.ok(raw.length > 500_000, 'expanded diagnostics exceed the old smaller cap');
  assert.ok(raw.length < 2_000_000);
});

test('oversized request traces and stored history are rejected with a recoverable warning', () => {
  const source = resultFixture(0, { downloadRequests: 81 });
  assert.equal(validateResult(source), null);
  const storage = new MemoryStorage();
  storage.setItem(HISTORY_KEY, ' '.repeat(2_000_001));
  assert.deepEqual(loadHistory(storage).items, []);
  assert.ok(loadHistory(storage).warning);
});
