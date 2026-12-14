import { createRequestScope, cacheBust, mbps, requestError, responseError, throwIfAborted, TestError } from './utils.js';
import { runTransferPool } from './transfer-pool.js';

export const UPLOAD_MAX_BYTES = 4_000_000;

// One random, incompressible pool per session. Its creation is outside all timings.
export function createUploadPayload(size = UPLOAD_MAX_BYTES) {
  if (!Number.isSafeInteger(size) || size < 1 || size > UPLOAD_MAX_BYTES) throw new RangeError('Invalid upload payload size.');
  if (!globalThis.crypto?.getRandomValues) throw new TestError('Browser ini tidak mendukung pembentukan payload acak.', 'UNSUPPORTED');
  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < bytes.length; offset += 65_536) {
    crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + 65_536, bytes.length)));
  }
  return new Blob([bytes], { type: 'application/octet-stream' });
}

// Fetch cannot report bytes received by the server while a request is in flight.
// A transfer becomes measurable only after the complete, validated server ACK.
async function sendUpload(task, { signal, requestId, startedAt }, timeoutMs) {
  const scope = createRequestScope(signal, timeoutMs);
  let response;
  try {
    throwIfAborted(scope.signal);
    response = await fetch(task.url, {
      method: 'POST', body: task.body, headers: { 'Content-Type': 'application/octet-stream' },
      signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    });
    const headersAt = performance.now();
    if (!response.ok) throw responseError(response);
    const raw = await response.text();
    const endedAt = performance.now();
    throwIfAborted(scope.signal);
    let data;
    try { data = JSON.parse(raw); } catch { throw new TestError('Konfirmasi upload server tidak valid.', 'INVALID_RESPONSE'); }
    if (!data || typeof data !== 'object') throw new TestError('Konfirmasi upload server tidak valid.', 'INVALID_RESPONSE');
    const durationMs = endedAt - startedAt;
    if (data.status !== 'ok' || !Number.isSafeInteger(data.receivedBytes) || data.receivedBytes !== task.bytes || durationMs <= 0) {
      throw new TestError('Jumlah byte yang dikonfirmasi server tidak sesuai payload. Hasil tidak disimpan.', 'UPLOAD_MISMATCH');
    }
    const report = {
      requestId, bytes: data.receivedBytes, startedAt, endedAt, durationMs,
      headersMs: headersAt - startedAt, responseBodyMs: endedAt - headersAt,
      status: response.status || 200,
    };
    // This optional diagnostic covers the Function's body-reading interval only.
    // It excludes gateway buffering and is never used to calculate throughput.
    if (Number.isFinite(data.readDurationMs) && data.readDurationMs >= 0) report.serverReadMs = data.readDurationMs;
    return report;
  } catch (error) {
    if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
    throw requestError(error, scope.signal);
  } finally {
    scope.dispose();
  }
}

function transferDiagnostics(report, phaseStartedAt) {
  const diagnostic = {
    requestId: report.requestId, bytes: report.bytes,
    startMs: report.startedAt - phaseStartedAt, endMs: report.endedAt - phaseStartedAt,
    durationMs: report.durationMs, headersMs: report.headersMs,
    responseBodyMs: report.responseBodyMs, status: report.status,
  };
  if (Number.isFinite(report.serverReadMs) && report.serverReadMs >= 0) diagnostic.serverReadMs = report.serverReadMs;
  return diagnostic;
}

export async function measureUpload({
  signal, payload, maxRequestBytes = UPLOAD_MAX_BYTES,
  targetMs = 10_000, timeoutMs = 25_000, maxBytes = 256_000_000,
  maxRequests = 80, initialConcurrency = 2, maxConcurrency = 8,
  adaptive = true, warmup = true, onWarmup = () => {}, onSample = () => {},
  onConcurrencyChange = () => {}, onActivity = () => {}, sustained = false, calibrate = false,
} = {}) {
  throwIfAborted(signal);
  if (!(payload instanceof Blob) || payload.size < 1) throw new TestError('Payload upload belum siap.', 'INVALID_PAYLOAD');
  const limit = Math.min(UPLOAD_MAX_BYTES, maxRequestBytes, payload.size);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TestError('Batas upload server tidak valid.', 'INVALID_RESPONSE');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isSafeInteger(maxRequests) || maxRequests < 1
    || !Number.isFinite(targetMs) || targetMs <= 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0
    || !Number.isSafeInteger(initialConcurrency) || initialConcurrency < 1
    || !Number.isSafeInteger(maxConcurrency) || maxConcurrency < initialConcurrency || maxConcurrency > 16) {
    throw new RangeError('Invalid upload measurement limits.');
  }

  const makeTask = bytes => ({
    bytes, body: payload.slice(0, bytes, 'application/octet-stream'), url: cacheBust('/api/upload'),
  });
  const warmupResult = { bytes: 0, durationMs: 0, requests: 0, excluded: true, transfers: [] };
  const warmupBytes = Math.min(1_000_000, limit);
  const minimumRequestBytes = Math.min(64_000, limit);
  let size = Math.min(250_000, limit);
  let measuredConcurrency = initialConcurrency;
  let slowAcks = 0;

  // Warm-up counts towards both safety budgets, but never the measured phase.
  const skipReason = !warmup ? 'disabled' : maxRequests < 2 ? 'request-budget'
    : maxBytes < warmupBytes + minimumRequestBytes ? 'data-budget' : null;
  if (skipReason) {
    warmupResult.reason = skipReason;
    onWarmup({ state: 'skipped', bytes: 0, durationMs: 0, requests: 0, reason: skipReason });
  } else {
    onWarmup({ state: 'started', bytes: 0, durationMs: 0, requests: 0 });
    throwIfAborted(signal);
    const task = makeTask(warmupBytes);
    const startedAt = performance.now();
    const report = await sendUpload(task, { signal, requestId: 0, startedAt }, timeoutMs);
    warmupResult.bytes = report.bytes;
    warmupResult.durationMs = report.durationMs;
    warmupResult.requests = 1;
    warmupResult.transfers.push(transferDiagnostics(report, startedAt));
    const proposed = Math.round((report.bytes / report.durationMs * 1500) / 1000) * 1000;
    size = report.durationMs <= 2000 ? limit : Math.min(limit, Math.max(minimumRequestBytes, proposed));
    if (sustained && report.durationMs > 2000) {
      size = Math.min(limit, Math.max(minimumRequestBytes, Math.round(report.bytes / report.durationMs * 3000 / 1000) * 1000));
      measuredConcurrency = Math.min(2, initialConcurrency);
    }
    // A second, concurrent pilot warms the actual transfer path. Its entire
    // clock and confirmed bytes stay outside the measured phase.
    if (sustained && calibrate && report.durationMs <= 2000 && maxConcurrency >= 2
      && maxRequests >= 4 && maxBytes >= warmupResult.bytes + 2 * size + minimumRequestBytes) {
      const pilot = await runTransferPool({
        signal, targetMs: timeoutMs, maxBytes: 2 * size, maxRequests: 2,
        initialConcurrency: 2, maxConcurrency: 2, adaptive: false,
        chooseTask: ({ remainingBytes }) => makeTask(Math.min(size, remainingBytes)),
        transfer: (task, context) => sendUpload(task, context, timeoutMs),
      });
      for (const item of pilot.transfers) {
        const diagnostic = transferDiagnostics(item, startedAt);
        warmupResult.transfers.push(diagnostic);
        warmupResult.bytes += item.bytes;
      }
      warmupResult.durationMs = pilot.endedAt - startedAt;
      warmupResult.requests += pilot.transfers.length;
      const slowest = Math.max(...pilot.transfers.map(item => item.durationMs));
      if (slowest > 8000) {
        size = Math.max(minimumRequestBytes, Math.floor(size / 2));
        measuredConcurrency = Math.min(2, initialConcurrency);
      } else if (adaptive && mbps(pilot.transfers.reduce((sum, item) => sum + item.bytes, 0), pilot.durationMs) >= 25) {
        measuredConcurrency = Math.min(maxConcurrency, Math.max(initialConcurrency, 4));
      }
    }
    onWarmup({ state: 'completed', bytes: warmupResult.bytes, durationMs: warmupResult.durationMs, requests: warmupResult.requests });
  }
  throwIfAborted(signal);

  let bytes = 0;
  let requests = 0;
  let lastReport;
  let lastSample;
  let phaseStartedAt = 0;
  const emitSample = (state, force = false) => {
    if (!bytes || state.durationMs <= 0) return;
    if (lastSample && lastSample.bytes === bytes && lastSample.durationMs === state.durationMs
      && lastSample.activeRequests === state.activeRequests) return;
    if (!force && lastSample && state.durationMs - lastSample.durationMs < 200) return;
    const averageMbps = mbps(bytes, state.durationMs);
    lastSample = {
      mbps: averageMbps, averageMbps, bytes, durationMs: state.durationMs, requests,
      requestBytes: lastReport.bytes, requestSize: lastReport.bytes,
      activeRequests: state.activeRequests, concurrency: state.concurrency,
      concurrencyPeak: state.concurrencyPeak,
    };
    onSample(lastSample);
  };

  const result = await runTransferPool({
    signal, targetMs, maxBytes: maxBytes - warmupResult.bytes,
    maxRequests: maxRequests - warmupResult.requests,
    initialConcurrency: measuredConcurrency, maxConcurrency, adaptive,
    tuningMode: sustained ? 'sustained' : 'classic',
    onActivity: state => onActivity({
      activeRequests: state.activeRequests, concurrency: state.concurrency,
      completedRequests: state.requests, confirmedBytes: bytes, reservedBytes: state.reservedBytes,
      elapsedMs: state.startedAt === null ? 0 : performance.now() - state.startedAt,
    }),
    chooseTask: ({ remainingBytes }) => makeTask(Math.min(size, remainingBytes)),
    transfer: (task, context) => sendUpload(task, context, timeoutMs),
    onStart: ({ startedAt }) => { phaseStartedAt = startedAt; },
    onConcurrencyChange,
    onTransfer: (report, state) => {
      bytes += report.bytes;
      requests += 1;
      lastReport = report;
      emitSample(state);
      // Aim for ~1.5 s per acknowledged request. Size changes are bounded even
      // when concurrent requests finish out of order or a final tail is small.
      const proposed = Math.round((report.bytes / report.durationMs * 1500) / 1000) * 1000;
      if (sustained) {
        // Concurrent ACK latency includes queueing and shared bandwidth; do not
        // shrink every payload just because one ACK took >1.5 seconds.
        slowAcks = report.durationMs > 8000 ? slowAcks + 1 : 0;
        if (slowAcks >= 2 && report.bytes >= size) {
          size = Math.max(minimumRequestBytes, Math.floor(size / 2));
          slowAcks = 0;
        } else if (report.durationMs < 2000 && report.bytes >= size) {
          size = Math.min(limit, size * 2);
        }
      } else {
        size = Math.min(limit, size * 2, Math.max(minimumRequestBytes, Math.ceil(size / 2), proposed));
      }
    }
  });
  throwIfAborted(signal);
  if (!bytes || !result.durationMs) throw new TestError('Tidak ada byte upload yang dikonfirmasi server.', 'EMPTY_UPLOAD');
  emitSample(result, true);
  const transfers = result.transfers.map(report => transferDiagnostics(report, phaseStartedAt));
  return {
    value: mbps(bytes, result.durationMs), bytes, durationMs: result.durationMs, requests, transfers,
    shortMeasurement: result.durationMs < 3000, stopReason: result.stopReason,
    timingBasis: 'phase-wall-clock', concurrencyPeak: result.concurrencyPeak,
    concurrencyTimeline: result.concurrencyTimeline, warmup: warmupResult,
    totalTransferredBytes: bytes + warmupResult.bytes,
    requestDurationSumMs: transfers.reduce((total, transfer) => total + transfer.durationMs, 0),
  };
}
