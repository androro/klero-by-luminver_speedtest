import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SpeedtestController } from '../public/js/speedtest.js';
import { HISTORY_KEY, validateResult, loadHistory, saveResult, formatResultText } from '../public/js/results.js';

const serialTransfers = { warmup: false, initialConcurrency: 1, maxConcurrency: 1, adaptive: false };


class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

function resultFixture({ decoded = false } = {}) {
  const bytes = decoded ? 1_000_000 : 600_000;
  return {
    id: 'compression-result', timestamp: '2026-12-14T12:00:00.000Z',
    download: bytes * 8 / 1_000_000, upload: 2, ping: 20, jitter: 2,
    server: { name: 'Test fixture', platform: 'local', region: null },
    notes: [],
    details: {
      method: 'http-rtt-and-sequential-http-throughput-v2',
      download: {
        bytes, decodedBytes: 1_000_000, encodedBytes: decoded ? null : bytes,
        byteBasis: decoded ? 'decoded-body' : 'encoded-body', compressionDetected: true,
        durationMs: 1000, requests: 1, streaming: true,
        transfers: [{
          bytes, decodedBytes: 1_000_000, encodedBytes: decoded ? null : bytes,
          durationMs: 1000, contentEncoding: 'br', byteSource: decoded ? 'decoded-fallback' : 'resource-timing',
        }],
      },
      upload: { bytes: 250_000, durationMs: 1000, requests: 1, transfers: [{ bytes: 250_000, durationMs: 1000 }] },
      pingSamples: [18, 20, 22], warmupDiscarded: true, elapsedMs: 2100,
    },
  };
}

test('compression history preserves both byte counts and their measurement source without arbitrary fields', () => {
  const storage = new MemoryStorage();
  const result = resultFixture();
  result.details.download.transfers[0].payload = 'must-not-save';
  result.client = { ip: '1.1.1.1' };
  assert.equal(saveResult(result, storage).warning, null);
  const saved = loadHistory(storage).items[0];
  assert.equal(saved.details.method, 'http-rtt-and-sequential-http-throughput-v2');
  assert.equal(saved.details.download.byteBasis, 'encoded-body');
  assert.equal(saved.details.download.bytes, 600_000);
  assert.equal(saved.details.download.encodedBytes, 600_000);
  assert.equal(saved.details.download.decodedBytes, 1_000_000);
  assert.equal(saved.details.download.compressionDetected, true);
  assert.equal(saved.details.download.transfers[0].byteSource, 'resource-timing');
  assert.equal(saved.details.download.transfers[0].contentEncoding, 'br');
  assert.doesNotMatch(storage.getItem(HISTORY_KEY), /must-not-save|1\.1\.1\.1/);
  const copied = formatResultText(saved);
  assert.match(copied, /Download: 4,80 Mbps/);
  assert.match(copied, /body HTTP sebelum dekompresi/);
  assert.match(copied, /tidak mencakup header atau overhead transport/);
});

test('decoded fallback remains explicit after saving, reloading, and copying the result', () => {
  const storage = new MemoryStorage();
  const result = resultFixture({ decoded: true });
  // Earlier encoded metadata is still retained even though the phase now uses decoded bytes.
  result.details.download.bytes = 6_000_000;
  result.details.download.decodedBytes = 6_000_000;
  result.details.download.durationMs = 2000;
  result.details.download.requests = 2;
  result.details.download.transfers.unshift({
    bytes: 5_000_000, decodedBytes: 5_000_000, encodedBytes: 3_000_000,
    durationMs: 1000, contentEncoding: 'gzip', byteSource: 'content-length',
  });
  result.download = 24;
  assert.equal(saveResult(result, storage).warning, null);
  const saved = loadHistory(storage).items[0];
  assert.equal(saved.details.download.byteBasis, 'decoded-body');
  assert.equal(saved.details.download.encodedBytes, null);
  assert.equal(saved.details.download.transfers[0].bytes, 5_000_000);
  assert.equal(saved.details.download.transfers[0].encodedBytes, 3_000_000);
  assert.equal(saved.details.download.transfers[1].byteSource, 'decoded-fallback');
  const copied = formatResultText(saved);
  assert.match(copied, /Download \(throughput aplikasi\): 24,00 Mbps/);
  assert.match(copied, /byte payload setelah dekompresi/);
  assert.doesNotMatch(copied, /Download: 24,00 Mbps|Basis download: byte body HTTP/);
});

test('invalid compression audit metadata cannot be saved as a trustworthy byte basis', () => {
  const mutations = [
    detail => { detail.byteBasis = 'wire'; },
    detail => { detail.encodedBytes = null; },
    detail => { detail.decodedBytes = Infinity; },
    detail => { detail.bytes = 1_000_000; },
    detail => { detail.transfers[0].bytes = 1_000_000; },
    detail => { detail.transfers[0].byteSource = 'estimated'; },
  ];
  for (const mutate of mutations) {
    const result = resultFixture();
    mutate(result.details.download);
    assert.equal(validateResult(result), null);
    const storage = new MemoryStorage();
    assert.ok(saveResult(result, storage).warning);
    assert.equal(storage.getItem(HISTORY_KEY), null);
  }
});

test('version 1 history remains readable and is not relabeled as a new measurement', () => {
  const storage = new MemoryStorage();
  const legacy = resultFixture();
  legacy.details.method = 'http-rtt-and-sequential-http-throughput-v1';
  legacy.details.download = {
    bytes: 600_000, durationMs: 1000, requests: 1, streaming: true,
    transfers: [{ bytes: 600_000, durationMs: 1000 }],
  };
  storage.setItem(HISTORY_KEY, JSON.stringify([legacy]));
  const loaded = loadHistory(storage);
  assert.equal(loaded.warning, null);
  assert.equal(loaded.items.length, 1);
  assert.equal(loaded.items[0].details.method, 'http-rtt-and-sequential-http-throughput-v1');
  assert.equal(loaded.items[0].details.download.byteBasis, undefined);
  const copied = formatResultText(loaded.items[0]);
  assert.match(copied, /Download: 4,80 Mbps/);
  assert.doesNotMatch(copied, /Basis download:|throughput aplikasi/);
});

function installCompressedControllerFixture(context, { contentLength = '600000' } = {}) {
  let clock = 0;
  const observations = { requests: [], cancelledReaders: 0 };
  context.mock.method(performance, 'now', () => clock);
  context.mock.method(performance, 'getEntriesByName', () => []);
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url, 'https://fixture.example').pathname;
    observations.requests.push(path);
    clock += 10;
    if (path === '/api/info') return {
      ok: true, body: null, async json() {
        return { status: 'ok', server: { name: 'Fixture', platform: 'local' }, limits: { uploadMaxBytes: 250_000 } };
      },
    };
    if (path === '/api/ping') return { ok: true, body: null, async text() { clock += 10; return '{"status":"ok"}'; } };
    if (path === '/assets/payloads/1mb.bin') {
      let chunks = 0;
      const headers = new Headers({ 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip' });
      if (contentLength !== null) headers.set('Content-Length', contentLength);
      return {
        ok: true, headers,
        body: { getReader() { return {
          async read() {
            clock += 100;
            if (chunks++ === 4) return { done: true };
            return { done: false, value: new Uint8Array(250_000) };
          },
          async cancel() { observations.cancelledReaders += 1; }, releaseLock() {},
        }; } },
      };
    }
    if (path === '/api/upload') return {
      ok: true, body: null,
      async text() { clock += 100; return JSON.stringify({ status: 'ok', receivedBytes: options.body.size }); },
    };
    throw new Error('Unexpected fixture request.');
  });
  return observations;
}

const controllerOptions = {
  ping: { sampleCount: 3, intervalMs: 0 },
  download: { ...serialTransfers, maxBytes: 1_000_000, maxRequests: 1 },
  upload: { ...serialTransfers, maxBytes: 250_000, maxRequests: 1 },
};

test('controller forwards decoded progress without publishing speeds until compressed file completion', async context => {
  installCompressedControllerFixture(context);
  const controller = new SpeedtestController(controllerOptions);
  const progress = [];
  const downloadSamples = [];
  controller.addEventListener('downloadprogress', ({ detail }) => {
    progress.push(detail);
    assert.equal(downloadSamples.length, 0, 'compressed progress cannot imply observed encoded speed');
  });
  controller.addEventListener('sample', ({ detail }) => {
    if (detail.phase === 'download') downloadSamples.push(detail);
  });
  const result = await controller.start();
  assert.ok(progress.length >= 2);
  assert.equal(progress[0].compressed, true);
  assert.ok(progress[0].requestDecodedBytes < 1_000_000);
  assert.equal(downloadSamples.length, 1);
  assert.equal(downloadSamples[0].bytes, 600_000);
  assert.equal(result.details.download.byteBasis, 'encoded-body');
  assert.equal(result.details.method, 'http-rtt-and-adaptive-parallel-http-v3');
  assert.ok(result.notes.some(note => /CDN mengompresi/.test(note)));
  assert.equal(result.notes.some(note => /throughput aplikasi/.test(note)), false);
  assert.ok(validateResult(result));
});

test('controller completes missing-metadata fallback with a visible, persistent method note', async context => {
  installCompressedControllerFixture(context, { contentLength: null });
  const controller = new SpeedtestController(controllerOptions);
  const warnings = [];
  controller.addEventListener('warning', ({ detail }) => warnings.push(detail.message));
  const result = await controller.start();
  assert.equal(controller.state, 'completed');
  assert.equal(result.details.download.byteBasis, 'decoded-body');
  assert.ok(warnings.some(note => /Seluruh hasil download.*setelah dekompresi/.test(note)));
  assert.ok(result.notes.some(note => /throughput aplikasi/.test(note)));
  const storage = new MemoryStorage();
  assert.equal(saveResult(result, storage).warning, null);
  assert.match(formatResultText(loadHistory(storage).items[0]), /Download \(throughput aplikasi\)/);
});

test('cancelling from compressed progress stops the controller before upload and completion', async context => {
  const observations = installCompressedControllerFixture(context);
  const controller = new SpeedtestController(controllerOptions);
  let completed = false;
  controller.addEventListener('complete', () => { completed = true; });
  controller.addEventListener('downloadprogress', () => controller.cancel());
  assert.equal(await controller.start(), null);
  assert.equal(controller.state, 'cancelled');
  assert.equal(controller.running, false);
  assert.equal(completed, false);
  assert.equal(observations.cancelledReaders, 1);
  assert.equal(observations.requests.includes('/api/upload'), false);
});
