import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createDevServer } from '../scripts/dev.mjs';
import { measureDownload } from '../public/js/download.js';
import { SpeedtestController, PHASES } from '../public/js/speedtest.js';
import { validateResult } from '../public/js/results.js';
import pingHandler from '../api/ping.js';
import infoHandler from '../api/info.js';

const serialTransfers = { warmup: false, initialConcurrency: 1, maxConcurrency: 1, adaptive: false };


// Real native Fetch, performance.now(), TCP/HTTP and ReadableStream integration.
// These are loopback functional tests, not browser or ISP-speed certification.
const nativeFetch = globalThis.fetch;

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function stop(server) {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

function absoluteFetch(base, calls) {
  return (input, init = {}) => {
    const url = new URL(input, base);
    calls.push({ path: url.pathname, method: init.method || 'GET', url: url.href });
    return nativeFetch(url, init);
  };
}

function checkThroughput(value, bytes, durationMs) {
  const independentlyCalculated = (bytes / 1_000_000 * 8) / (durationMs / 1000);
  assert.ok(Number.isFinite(value) && value > 0);
  assert.ok(durationMs > 0);
  assert.ok(Math.abs(value - independentlyCalculated) <= independentlyCalculated * 1e-12);
}

test('real HTTP controller completes ping, jitter, streamed download and acknowledged upload', async () => {
  const server = createDevServer();
  const receivedUploads = [];
  server.on('request', req => {
    if (!req.url.startsWith('/api/upload')) return;
    let received = 0;
    req.on('data', chunk => { received += chunk.length; });
    req.once('end', () => receivedUploads.push(received));
  });
  const calls = [];
  const base = await listen(server);
  globalThis.fetch = absoluteFetch(base, calls);
  try {
    const controller = new SpeedtestController({
      ping: { sampleCount: 3, intervalMs: 0 },
      download: { ...serialTransfers, maxBytes: 16_000_000, targetMs: 30_000 },
      upload: { ...serialTransfers, maxBytes: 1_250_000, targetMs: 30_000 },
    });
    const states = [];
    const pingSamples = [];
    const transferSamples = [];
    let completions = 0;
    controller.addEventListener('statechange', event => {
      if (states.at(-1) !== event.detail.state) states.push(event.detail.state);
    });
    controller.addEventListener('pingprogress', event => pingSamples.push(event.detail));
    controller.addEventListener('sample', event => transferSamples.push(event.detail));
    controller.addEventListener('complete', () => { completions += 1; });

    const pending = controller.start();
    await assert.rejects(controller.start(), error => error.code === 'BUSY');
    const result = await pending;
    assert.ok(validateResult(result), 'real phase diagnostics must survive history validation');

    assert.deepEqual(states, PHASES);
    assert.equal(controller.running, false);
    assert.equal(controller.state, 'completed');
    assert.equal(completions, 1);
    assert.equal(result.server.platform, 'local');
    assert.equal(pingSamples.length, 4);
    assert.equal(pingSamples[0].warmup, true);
    assert.equal(result.details.warmupDiscarded, true);
    assert.equal(result.details.pingSamples.length, 3);
    assert.ok(result.details.pingSamples.every(value => value > 0));
    const sorted = [...result.details.pingSamples].sort((a, b) => a - b);
    assert.equal(result.ping, sorted[1]);
    const [first, second, third] = result.details.pingSamples;
    assert.equal(result.jitter, (Math.abs(second - first) + Math.abs(third - second)) / 2);

    const download = result.details.download;
    const upload = result.details.upload;
    assert.equal(download.bytes, 16_000_000);
    assert.equal(download.streaming, true);
    assert.deepEqual(download.transfers.map(item => item.bytes), [1_000_000, 5_000_000, 10_000_000]);
    assert.equal(upload.bytes, 1_250_000);
    assert.equal(receivedUploads.reduce((sum, bytes) => sum + bytes, 0), upload.bytes);
    assert.deepEqual(receivedUploads, upload.transfers.map(item => item.bytes));
    assert.ok(receivedUploads.every(bytes => bytes > 0 && bytes <= 4_000_000));
    for (const phase of ['download', 'upload']) {
      const detail = result.details[phase];
      assert.equal(detail.timingBasis, 'phase-wall-clock');
      assert.ok(Math.abs(detail.durationMs - Math.max(...detail.transfers.map(item => item.endMs))) < 1e-6);
      const summedRequestTime = detail.transfers.reduce((sum, item) => sum + item.durationMs, 0);
      assert.ok(Math.abs(detail.requestDurationSumMs - summedRequestTime) < 1e-6);
      assert.ok(detail.durationMs >= summedRequestTime - 1e-6, 'serial phase time includes gaps between requests');
      assert.equal(detail.bytes, detail.transfers.reduce((sum, item) => sum + item.bytes, 0));
      checkThroughput(result[phase], detail.bytes, detail.durationMs);
      assert.ok(transferSamples.some(sample => sample.phase === phase && sample.bytes > 0 && sample.mbps > 0));
    }
    assert.ok(result.details.elapsedMs >= download.durationMs + upload.durationMs);
    assert.equal(calls.filter(call => call.path === '/api/info').length, 1);
    assert.equal(calls.filter(call => call.path === '/api/ping').length, 4);
    assert.equal(calls.filter(call => call.path === '/api/upload').length, upload.requests);
    assert.equal(new Set(calls.map(call => call.url)).size, calls.length, 'every measurement uses a distinct cache-busting URL');
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});

function slowTransferServer({ stall = false } = {}) {
  const observations = { bytesWritten: 0, activeStreams: 0, closed: false };
  let reportClosed;
  const closed = new Promise(resolve => { reportClosed = resolve; });
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/api/info') { infoHandler(req, res); return; }
    if (pathname === '/api/ping') { pingHandler(req, res); return; }
    if (pathname === '/assets/payloads/1mb.bin') {
      observations.activeStreams += 1;
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': '1000000',
        'Cache-Control': 'no-store, no-transform',
      });
      res.flushHeaders();
      let bytes = 0;
      const timer = setInterval(() => {
        const length = Math.min(16_384, 1_000_000 - bytes);
        if (length > 0) {
          // A deterministic test fixture sent through real HTTP; no app data is mocked.
          res.write(Buffer.alloc(length, 0xa5));
          bytes += length;
          observations.bytesWritten += length;
        }
        if (stall && bytes >= 32_768) clearInterval(timer);
        if (bytes >= 1_000_000) { clearInterval(timer); res.end(); }
      }, 15);
      res.once('close', () => {
        clearInterval(timer);
        observations.activeStreams -= 1;
        observations.closed = true;
        reportClosed();
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  return { server, observations, closed };
}

async function assertClosed(closed) {
  let timer;
  try {
    await Promise.race([
      closed,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('HTTP transfer did not close')), 1500); }),
    ]);
  } finally { clearTimeout(timer); }
}

test('cancelling a real streamed HTTP transfer closes the connection and schedules no upload', async () => {
  const { server, observations, closed } = slowTransferServer();
  const calls = [];
  const base = await listen(server);
  globalThis.fetch = absoluteFetch(base, calls);
  try {
    const controller = new SpeedtestController({ ping: { sampleCount: 3, intervalMs: 0 }, download: { ...serialTransfers } });
    let cancellationRequested = false;
    controller.addEventListener('sample', event => {
      if (event.detail.phase === 'download' && !cancellationRequested) {
        cancellationRequested = true;
        assert.equal(controller.cancel('Cancelled by live integration test.'), true);
      }
    });
    assert.equal(await controller.start(), null);
    await assertClosed(closed);
    assert.equal(cancellationRequested, true);
    assert.equal(controller.state, 'cancelled');
    assert.equal(controller.running, false);
    assert.equal(observations.closed, true);
    assert.equal(observations.activeStreams, 0);
    assert.ok(observations.bytesWritten > 0 && observations.bytesWritten < 1_000_000);
    assert.equal(calls.some(call => call.path === '/api/upload'), false);
    const requestCount = calls.length;
    const written = observations.bytesWritten;
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(calls.length, requestCount, 'no request was launched after cancellation settled');
    assert.equal(observations.bytesWritten, written, 'server transfer timer was cleaned up');
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});

test('a real stalled download times out and closes its HTTP stream', async () => {
  const { server, observations, closed } = slowTransferServer({ stall: true });
  const calls = [];
  const base = await listen(server);
  globalThis.fetch = absoluteFetch(base, calls);
  try {
    const controller = new SpeedtestController({
      ping: { sampleCount: 3, intervalMs: 0 },
      download: { ...serialTransfers, timeoutMs: 70 },
    });
    let failed;
    let completed = false;
    controller.addEventListener('failure', event => { failed = event.detail; });
    controller.addEventListener('complete', () => { completed = true; });
    await assert.rejects(controller.start(), error => error.code === 'TIMEOUT');
    await assertClosed(closed);
    assert.equal(controller.state, 'error');
    assert.equal(controller.running, false);
    assert.equal(failed.phase, 'download');
    assert.equal(completed, false);
    assert.equal(observations.activeStreams, 0);
    assert.ok(observations.bytesWritten < 1_000_000);
    assert.equal(calls.some(call => call.path === '/api/upload'), false);
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});


test('a continuously progressing HTTP download can exceed its idle timeout and complete', async () => {
  const { server, observations, closed } = slowTransferServer();
  const base = await listen(server);
  globalThis.fetch = absoluteFetch(base, []);
  try {
    const result = await measureDownload({ ...serialTransfers, timeoutMs: 250, maxBytes: 1_000_000, maxRequests: 1 });
    assert.equal(result.bytes, 1_000_000);
    assert.ok(result.durationMs > 250);
    await assertClosed(closed);
    assert.equal(observations.activeStreams, 0);
    checkThroughput(result.value, result.bytes, result.durationMs);
  } finally { globalThis.fetch = nativeFetch; await stop(server); }
});
