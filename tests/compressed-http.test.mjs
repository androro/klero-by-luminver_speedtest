import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { measureDownload } from '../public/js/download.js';

// Keep the legacy integrity fixtures serial; parallel scheduling is tested separately.
const serialTransfers = { warmup: false, initialConcurrency: 1, maxConcurrency: 1, adaptive: false };


// Real HTTP bodies are compressed by this fixture server and decoded by native
// Fetch. Only the optional Resource Timing API is unavailable in these tests,
// exercising the Content-Length and explicitly labelled decoded-body branches.
// These loopback tests do not measure the user's internet connection.
const nativeFetch = globalThis.fetch;

function encode(payload, encoding) {
  return encoding === 'gzip'
    ? gzipSync(payload, { level: 1 })
    : brotliCompressSync(payload, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function stop(server) {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

function withoutResourceTiming(context) {
  const observer = globalThis.PerformanceObserver;
  globalThis.PerformanceObserver = undefined;
  context.after(() => { globalThis.PerformanceObserver = observer; });
  context.mock.method(performance, 'getEntriesByName', () => []);
}

function useNativeFetch(base, calls) {
  globalThis.fetch = (input, init = {}) => {
    const url = new URL(input, base);
    calls.push({ url: url.href, path: url.pathname, cache: init.cache, signal: init.signal });
    return nativeFetch(url, init);
  };
}

function sendCompressed(res, body, encoding, includeLength = true) {
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': encoding,
    'Cache-Control': 'no-store, no-transform',
    ...(includeLength ? { 'Content-Length': String(body.length) } : {}),
  });
  // write() forces a chunked response without an inferred Content-Length.
  if (!includeLength) res.write(body);
  res.end(includeLength ? body : undefined);
}

function checkThroughput(result) {
  const expected = result.bytes * 8 / (result.durationMs / 1000) / 1_000_000;
  assert.ok(Number.isFinite(result.value) && result.value > 0);
  assert.ok(result.durationMs > 0);
  assert.ok(Math.abs(result.value - expected) <= expected * 1e-12);
  assert.equal(result.bytes, result.transfers.reduce((total, transfer) => total + transfer.bytes, 0));
  assert.equal(result.timingBasis, 'phase-wall-clock');
  const lastEnd = Math.max(...result.transfers.map(transfer => transfer.endMs));
  assert.ok(Math.abs(result.durationMs - lastEnd) < 1e-6, 'duration ends with the last measured response, before metadata lookup');
  assert.ok(result.durationMs >= result.transfers.reduce((total, transfer) => total + transfer.durationMs, 0) - 1e-6, 'serial wall time also includes gaps between requests');
}

for (const encoding of ['gzip', 'br']) {
  test(`real ${encoding} response uses its encoded Content-Length and validates the decoded payload`, async context => {
    withoutResourceTiming(context);
    const payload = Buffer.alloc(1_000_000, 0xa5);
    const body = encode(payload, encoding);
    assert.ok(body.length < payload.length / 100, 'fixture must expose the encoded/decoded distinction');
    const server = createServer((_req, res) => sendCompressed(res, body, encoding));
    const calls = [];
    const samples = [];
    const progress = [];
    const base = await listen(server);
    useNativeFetch(base, calls);
    try {
      const result = await measureDownload({ ...serialTransfers,
        maxBytes: payload.length,
        maxRequests: 3,
        targetMs: 30_000,
        onSample: sample => samples.push(sample),
        onProgress: item => progress.push(item),
      });
      assert.equal(result.bytes, body.length);
      assert.equal(result.encodedBytes, body.length);
      assert.equal(result.decodedBytes, payload.length);
      assert.equal(result.byteBasis, 'encoded-body');
      assert.equal(result.compressionDetected, true);
      assert.equal(result.streaming, true);
      assert.equal(result.requests, 1, 'the byte budget is based on decoded payload size');
      assert.equal(result.stopReason, 'data-budget');
      assert.equal(result.transfers[0].contentEncoding, encoding);
      assert.equal(result.transfers[0].byteSource, 'content-length');
      assert.equal(result.transfers[0].decodedBytes, payload.length);
      assert.equal(result.transfers[0].encodedBytes, body.length);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].cache, 'no-store');
      assert.ok(new URL(calls[0].url).searchParams.has('request'));
      assert.equal(samples.length, 1, 'compressed speed is reported only after the whole file arrives');
      assert.equal(samples[0].bytes, body.length);
      assert.equal(samples[0].decodedBytes, payload.length);
      assert.equal(samples[0].byteBasis, 'encoded-body');
      assert.ok(progress.some(item => item.requestDecodedBytes > 0));
      checkThroughput(result);
      const misleadingDecodedMbps = payload.length * 8 / (result.durationMs / 1000) / 1_000_000;
      assert.ok(result.value < misleadingDecodedMbps / 100, 'decoded bytes must not inflate HTTP-body throughput');
    } finally {
      globalThis.fetch = nativeFetch;
      await stop(server);
    }
  });
}

test('real gzip payload larger after compression is accepted without overrunning the decoded budget', async context => {
  withoutResourceTiming(context);
  const payload = await readFile(new URL('../public/assets/payloads/1mb.bin', import.meta.url));
  const body = encode(payload, 'gzip');
  assert.equal(payload.length, 1_000_000);
  assert.ok(body.length > payload.length, 'the existing random payload is incompressible');
  const server = createServer((_req, res) => sendCompressed(res, body, 'gzip'));
  const calls = [];
  const base = await listen(server);
  useNativeFetch(base, calls);
  try {
    const result = await measureDownload({ ...serialTransfers, maxBytes: payload.length, targetMs: 30_000 });
    assert.equal(result.bytes, body.length);
    assert.equal(result.encodedBytes, body.length);
    assert.equal(result.decodedBytes, payload.length);
    assert.equal(result.byteBasis, 'encoded-body');
    assert.equal(result.requests, 1);
    assert.equal(calls.length, 1);
    checkThroughput(result);
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});

test('real chunked compressed response without size metadata rebases the whole download to decoded bytes', async context => {
  withoutResourceTiming(context);
  const firstPayload = Buffer.alloc(1_000_000, 0xa5);
  const secondPayload = Buffer.alloc(5_000_000, 0x5a);
  const firstBody = encode(firstPayload, 'gzip');
  const secondBody = encode(secondPayload, 'br');
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/assets/payloads/1mb.bin') sendCompressed(res, firstBody, 'gzip');
    else if (path === '/assets/payloads/5mb.bin') sendCompressed(res, secondBody, 'br', false);
    else { res.writeHead(404); res.end(); }
  });
  const calls = [];
  const samples = [];
  const base = await listen(server);
  useNativeFetch(base, calls);
  try {
    const result = await measureDownload({ ...serialTransfers,
      maxBytes: 6_000_000,
      targetMs: 30_000,
      onSample: sample => samples.push(sample),
    });
    assert.equal(result.requests, 2);
    assert.equal(calls.length, 2);
    assert.equal(new Set(calls.map(call => call.url)).size, 2);
    assert.equal(result.bytes, 6_000_000);
    assert.equal(result.decodedBytes, 6_000_000);
    assert.equal(result.encodedBytes, null, 'unknown encoded bytes must remain explicitly unknown');
    assert.equal(result.byteBasis, 'decoded-body');
    assert.equal(result.compressionDetected, true);
    assert.deepEqual(result.transfers.map(transfer => transfer.bytes), [1_000_000, 5_000_000]);
    assert.equal(result.transfers[0].encodedBytes, firstBody.length, 'available evidence is preserved');
    assert.equal(result.transfers[0].byteSource, 'content-length');
    assert.equal(result.transfers[1].encodedBytes, null);
    assert.equal(result.transfers[1].byteSource, 'decoded-fallback');
    assert.equal(samples.at(-1).byteBasis, 'decoded-body');
    assert.equal(samples.at(-1).bytes, 6_000_000);
    assert.equal(samples.at(-1).resetPhase, true, 'the UI must discard graph samples with the old byte basis');
    checkThroughput(result);
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});

async function assertClosed(closed) {
  let timeout;
  try {
    await Promise.race([
      closed,
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Compressed HTTP stream did not close')), 1500); }),
    ]);
  } finally { clearTimeout(timeout); }
}

test('parallel compressed HTTP transfers retain one byte basis when one response lacks encoded-size metadata', async context => {
  withoutResourceTiming(context);
  const firstBody = encode(Buffer.alloc(1_000_000, 0xa5), 'gzip');
  const secondBody = encode(Buffer.alloc(5_000_000, 0x5a), 'br');
  let active = 0;
  let peak = 0;
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const first = pathname.endsWith('/1mb.bin');
    const body = first ? firstBody : secondBody;
    active += 1;
    peak = Math.max(peak, active);
    const timer = setTimeout(() => sendCompressed(res, body, first ? 'gzip' : 'br', first), 120);
    res.once('close', () => { active -= 1; clearTimeout(timer); });
  });
  const calls = [];
  const samples = [];
  const base = await listen(server);
  useNativeFetch(base, calls);
  try {
    const result = await measureDownload({
      warmup: false, initialConcurrency: 2, maxConcurrency: 2, adaptive: false,
      maxBytes: 6_000_000, maxRequests: 2, targetMs: 30_000,
      onSample: sample => samples.push(sample),
    });
    assert.equal(peak, 2);
    assert.equal(result.concurrencyPeak, 2);
    assert.equal(calls.length, 2);
    assert.equal(result.bytes, 6_000_000);
    assert.equal(result.decodedBytes, 6_000_000);
    assert.equal(result.encodedBytes, null);
    assert.equal(result.byteBasis, 'decoded-body');
    assert.deepEqual(result.transfers.map(item => item.bytes), [1_000_000, 5_000_000]);
    assert.deepEqual(result.transfers.map(item => item.encodedBytes), [firstBody.length, null]);
    assert.equal(samples.filter(sample => sample.resetPhase).length, 1);
    assert.equal(samples.at(-1).byteBasis, 'decoded-body');
    assert.equal(samples.at(-1).averageMbps, result.value);
    assert.ok(result.requestDurationSumMs > result.durationMs * 1.5, 'compressed bodies still overlap on a shared clock');
    assert.ok(Math.abs(result.durationMs - Math.max(...result.transfers.map(item => item.endMs))) < 1e-6);
    assert.equal(result.value, result.bytes * 8 / (result.durationMs * 1000));
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});

test('cancelling a real compressed stream closes its socket and leaves no later requests or speed samples', async context => {
  withoutResourceTiming(context);
  const payload = await readFile(new URL('../public/assets/payloads/1mb.bin', import.meta.url));
  const body = encode(payload, 'gzip');
  const observations = { activeStreams: 0, bytesWritten: 0, closed: false };
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  const server = createServer((_req, res) => {
    observations.activeStreams += 1;
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'gzip',
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store, no-transform',
    });
    res.flushHeaders();
    const timer = setInterval(() => {
      const end = Math.min(observations.bytesWritten + 16_384, body.length);
      res.write(body.subarray(observations.bytesWritten, end));
      observations.bytesWritten = end;
      if (end === body.length) { clearInterval(timer); res.end(); }
    }, 15);
    res.once('close', () => {
      clearInterval(timer);
      observations.activeStreams -= 1;
      observations.closed = true;
      resolveClosed();
    });
  });
  const calls = [];
  const samples = [];
  const base = await listen(server);
  useNativeFetch(base, calls);
  const controller = new AbortController();
  let cancellationRequested = false;
  try {
    await assert.rejects(measureDownload({ ...serialTransfers,
      signal: controller.signal,
      targetMs: 30_000,
      onSample: sample => samples.push(sample),
      onProgress: progress => {
        if (!cancellationRequested && progress.requestDecodedBytes > 0) {
          cancellationRequested = true;
          controller.abort(new DOMException('Compressed test cancelled.', 'AbortError'));
        }
      },
    }), error => error.name === 'AbortError');
    await assertClosed(closed);
    assert.equal(cancellationRequested, true);
    assert.equal(observations.closed, true);
    assert.equal(observations.activeStreams, 0);
    assert.ok(observations.bytesWritten > 0 && observations.bytesWritten < body.length);
    assert.equal(calls.length, 1);
    assert.equal(samples.length, 0, 'no encoded speed was invented before a completed compressed transfer');
    const written = observations.bytesWritten;
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(observations.bytesWritten, written, 'the server transfer timer stopped');
    assert.equal(calls.length, 1, 'no additional request started after cancellation settled');
  } finally {
    globalThis.fetch = nativeFetch;
    await stop(server);
  }
});
