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

// XHR exposes browser-reported payload progress, not server receipt. The
// existing Fetch path remains available when XHR is absent. Neither path
// counts a byte in the final result before the validated server ACK.
function xhrUpload(task, signal, onProgress, touch) {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    const xhr = new XMLHttpRequest();
    let headersAt = null;
    let settled = false;
    let loaded = 0;
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      xhr.upload.removeEventListener('progress', progress);
      xhr.removeEventListener('readystatechange', headers);
      xhr.removeEventListener('load', load);
      xhr.removeEventListener('error', error);
      xhr.removeEventListener('abort', aborted);
      xhr.removeEventListener('timeout', timeout);
    };
    const finish = (failure, value, stop = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (stop) { try { xhr.abort(); } catch {} }
      if (failure) reject(failure); else resolve(value);
    };
    const onAbort = () => finish(signal.reason || new DOMException('Upload dibatalkan.', 'AbortError'), null, true);
    const progress = event => {
      if (settled || signal.aborted || !Number.isSafeInteger(event.loaded)) return;
      // Ignore invalid, duplicate or regressive counters. A request may report
      // its entire body in one event; no intermediate samples are invented.
      if (event.loaded <= loaded || event.loaded > task.bytes) return;
      loaded = event.loaded;
      touch();
      try { onProgress(loaded); } catch (failure) { finish(failure, null, true); }
    };
    const headers = () => { if (xhr.readyState === 2 && headersAt === null) { headersAt = performance.now(); touch(); } };
    const load = () => {
      const endedAt = performance.now();
      try {
        throwIfAborted(signal);
        const expected = new URL(task.url, globalThis.location.href).href;
        if (xhr.responseURL !== expected) throw new TestError('Endpoint upload dialihkan. Pengukuran dihentikan.', 'INVALID_RESPONSE');
        if (xhr.status < 200 || xhr.status >= 300) throw responseError({ status: xhr.status, headers: { get: name => xhr.getResponseHeader(name) } });
        finish(null, { raw: xhr.responseText, status: xhr.status, headersAt: headersAt ?? endedAt, endedAt });
      } catch (failure) { finish(failure); }
    };
    const error = () => finish(new TestError('Transfer upload gagal.', 'NETWORK'));
    const aborted = () => finish(signal.reason || new DOMException('Upload dibatalkan.', 'AbortError'));
    const timeout = () => finish(new TestError('Request upload melewati batas waktu.', 'TIMEOUT'));
    // Register before open for browser interoperability. Same-origin endpoint;
    // XHR follows redirects natively, so verify the final response URL.
    xhr.upload.addEventListener('progress', progress);
    xhr.addEventListener('readystatechange', headers);
    xhr.addEventListener('load', load);
    xhr.addEventListener('error', error);
    xhr.addEventListener('abort', aborted);
    xhr.addEventListener('timeout', timeout);
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      xhr.open('POST', task.url, true);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      throwIfAborted(signal);
      xhr.send(task.body);
    } catch (failure) { finish(failure, null, true); }
  });
}

async function sendUpload(task, { signal, requestId, startedAt }, timeoutMs, onProgress = null) {
  const scope = createRequestScope(signal, timeoutMs);
  let response;
  try {
    throwIfAborted(scope.signal);
    let raw, status, headersAt, endedAt;
    if (typeof globalThis.XMLHttpRequest === 'function' && globalThis.location?.href) {
      ({ raw, status, headersAt, endedAt } = await xhrUpload(task, scope.signal, loaded => onProgress?.(loaded), scope.touch));
    } else {
      response = await fetch(task.url, {
        method: 'POST', body: task.body, headers: { 'Content-Type': 'application/octet-stream' },
        signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
      });
      headersAt = performance.now();
      scope.touch();
      if (!response.ok) throw responseError(response);
      raw = await response.text();
      endedAt = performance.now();
      status = response.status || 200;
    }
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
      status,
    };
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
  onConcurrencyChange = () => {}, onActivity = () => {}, onMeasuredStart = () => {}, sustained = false, calibrate = false, resilient = false,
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
  const warmupBytes = Math.min(resilient ? 16_000 : 1_000_000, limit);
  const minimumRequestBytes = Math.min(resilient ? 4_000 : 64_000, limit);
  let size = Math.min(250_000, limit);
  let measuredConcurrency = initialConcurrency;
  let slowAcks = 0;
  let measuredMaxConcurrency = maxConcurrency;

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
    if (resilient) {
      const rate = report.bytes / report.durationMs;
      size = Math.min(limit, Math.max(minimumRequestBytes, Math.min(report.bytes * 8, Math.floor(rate * 2500))));
      if (report.durationMs > 2000) {
        measuredConcurrency = 1;
        measuredMaxConcurrency = 1;
      } else if (report.durationMs > 500) {
        measuredConcurrency = Math.min(2, initialConcurrency);
        measuredMaxConcurrency = Math.min(4, maxConcurrency);
      }
    }
    // A second, concurrent pilot warms the actual transfer path. Its entire
    // clock and confirmed bytes stay outside the measured phase.
    if (sustained && calibrate && report.durationMs <= 2000 && measuredMaxConcurrency >= 2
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
        measuredConcurrency = Math.min(measuredMaxConcurrency, Math.max(initialConcurrency, 4));
      }
    }
    onWarmup({ state: 'completed', bytes: warmupResult.bytes, durationMs: warmupResult.durationMs, requests: warmupResult.requests });
  }
  throwIfAborted(signal);

  let bytes = 0;
  let requests = 0;
  let lastReport;
  let lastSample;
  let phaseStartedAt = null;
  const pendingProgress = new Map();
  let sawBrowserProgress = false;
  let activity = { activeRequests: 0, concurrency: measuredConcurrency, concurrencyPeak: 0 };
  const observedBytes = () => bytes + [...pendingProgress.values()].reduce((sum, loaded) => sum + loaded, 0);
  const emitSample = (state, force = false, final = false) => {
    const count = final ? bytes : observedBytes();
    if (!count || state.durationMs <= 0) return;
    const browserProgress = sawBrowserProgress && !final;
    const basis = browserProgress ? 'browser-progress' : 'server-ack';
    if (lastSample && lastSample.bytes === count && lastSample.durationMs === state.durationMs
      && lastSample.activeRequests === state.activeRequests && lastSample.byteBasis === basis) return;
    if (!force && lastSample && state.durationMs - lastSample.durationMs < (sawBrowserProgress ? 100 : 200)) return;
    const averageMbps = mbps(count, state.durationMs);
    lastSample = {
      mbps: averageMbps, averageMbps, bytes: count, confirmedBytes: bytes, durationMs: state.durationMs, requests,
      requestBytes: lastReport?.bytes ?? 0, requestSize: lastReport?.bytes ?? 0,
      activeRequests: state.activeRequests, concurrency: state.concurrency,
      concurrencyPeak: state.concurrencyPeak, byteBasis: basis, final,
    };
    onSample(lastSample);
  };

  const result = await runTransferPool({
    signal, targetMs, maxBytes: maxBytes - warmupResult.bytes,
    maxRequests: maxRequests - warmupResult.requests,
    initialConcurrency: measuredConcurrency, maxConcurrency: measuredMaxConcurrency, adaptive,
    tuningMode: sustained ? 'sustained' : 'classic',
    onActivity: state => {
      activity = state;
      onActivity({
        activeRequests: state.activeRequests, concurrency: state.concurrency,
        completedRequests: state.requests, confirmedBytes: bytes, reservedBytes: state.reservedBytes,
        observedBytes: observedBytes(),
        elapsedMs: state.startedAt === null ? 0 : performance.now() - state.startedAt,
      });
    },
    chooseTask: ({ remainingBytes }) => makeTask(Math.min(size, remainingBytes)),
    transfer: (task, context) => sendUpload(task, context, timeoutMs, loaded => {
      throwIfAborted(context.signal);
      sawBrowserProgress = true;
      pendingProgress.set(context.requestId, loaded);
      if (phaseStartedAt !== null) emitSample({ ...activity, durationMs: performance.now() - phaseStartedAt });
    }),
    onStart: ({ startedAt }) => { phaseStartedAt = startedAt; onMeasuredStart(startedAt); },
    onConcurrencyChange,
    onTransfer: (report, state) => {
      pendingProgress.delete(report.requestId);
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
  emitSample(result, true, true);
  const transfers = result.transfers.map(report => transferDiagnostics(report, phaseStartedAt));
  return {
    value: mbps(bytes, result.durationMs), bytes, liveProgress: sawBrowserProgress, durationMs: result.durationMs, requests, transfers,
    shortMeasurement: result.durationMs < 3000, stopReason: result.stopReason,
    timingBasis: 'phase-wall-clock', concurrencyPeak: result.concurrencyPeak,
    concurrencyTimeline: result.concurrencyTimeline, warmup: warmupResult,
    totalTransferredBytes: bytes + warmupResult.bytes,
    requestDurationSumMs: transfers.reduce((total, transfer) => total + transfer.durationMs, 0),
  };
}
