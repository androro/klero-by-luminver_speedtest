import { createRequestScope, cacheBust, mbps, requestError, responseError, throwIfAborted, TestError } from './utils.js';
import { observeResourceTiming } from './resource-timing.js';
import { runTransferPool } from './transfer-pool.js';

export const DOWNLOAD_PAYLOADS = Object.freeze([
  { bytes: 1_000_000, path: '/assets/payloads/1mb.bin' },
  { bytes: 5_000_000, path: '/assets/payloads/5mb.bin' },
  { bytes: 10_000_000, path: '/assets/payloads/10mb.bin' },
]);
const SMALL_PAYLOADS = Object.freeze([
  { bytes: 4_000, path: '/assets/payloads/4kb.bin' },
  { bytes: 16_000, path: '/assets/payloads/16kb.bin' },
  { bytes: 64_000, path: '/assets/payloads/64kb.bin' },
  { bytes: 256_000, path: '/assets/payloads/256kb.bin' },
]);
const positiveBytes = value => Number.isSafeInteger(value) && value > 0;

function contentLength(response) {
  const value = response.headers.get('Content-Length')?.trim();
  if (!value || !/^\d+$/.test(value)) return null;
  const bytes = Number(value);
  return positiveBytes(bytes) ? bytes : null;
}

function encodedSize(entry, response, decodedBytes) {
  // transferSize includes headers; it is never a body-byte numerator.
  if (positiveBytes(entry?.encodedBodySize) &&
      (entry.decodedBodySize === undefined || entry.decodedBodySize === 0 || entry.decodedBodySize === decodedBytes)) {
    return { bytes: entry.encodedBodySize, source: 'resource-timing' };
  }
  const length = contentLength(response);
  return length === null ? { bytes: null, source: 'decoded-fallback' }
    : { bytes: length, source: 'content-length' };
}

async function receivePayload(task, { signal, requestId, startedAt }, timeoutMs, onProgress = () => {}) {
  const scope = createRequestScope(signal, timeoutMs);
  const timing = observeResourceTiming(task.url);
  let response;
  let reader;
  let done = false;
  let received = 0;
  let streaming = true;
  try {
    throwIfAborted(scope.signal);
    response = await fetch(task.url, { signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
    const headersAt = performance.now();
    scope.touch();
    if (!response.ok) throw responseError(response);
    const type = response.headers.get('Content-Type') || '';
    const contentEncoding = (response.headers.get('Content-Encoding') || 'identity').trim().toLowerCase() || 'identity';
    const compressed = contentEncoding !== 'identity';
    if (!type.toLowerCase().startsWith('application/octet-stream')) {
      throw new TestError('File download tidak tersedia sebagai payload biner. Periksa routing static assets.', 'INVALID_PAYLOAD');
    }
    if (response.body?.getReader) {
      reader = response.body.getReader();
      while (true) {
        throwIfAborted(scope.signal);
        const chunk = await reader.read();
        throwIfAborted(scope.signal);
        if (chunk.done) { done = true; break; }
        received += chunk.value.byteLength;
        if (chunk.value.byteLength > 0) scope.touch();
        if (received > task.bytes) throw new TestError('Ukuran file download melebihi ukuran yang diharapkan.', 'INVALID_PAYLOAD');
        onProgress({ requestId, decodedBytes: received, requestSize: task.bytes,
          compressed, streaming, now: performance.now() });
      }
    } else {
      streaming = false;
      const buffer = await response.arrayBuffer();
      received = buffer.byteLength;
      done = true;
    }
    const endedAt = performance.now();
    throwIfAborted(scope.signal);
    if (received !== task.bytes || endedAt <= startedAt) {
      throw new TestError('Payload download tidak lengkap atau durasi tidak valid. Hasil tidak disimpan.', 'INCOMPLETE_DOWNLOAD');
    }
    onProgress({ requestId, decodedBytes: received, requestSize: task.bytes,
      compressed, streaming, now: endedAt });
    throwIfAborted(scope.signal);
    scope.dispose();
    // Freeze the network end time before optional timing metadata arrives.
    const entry = await timing.finish(signal, { waitMs: compressed ? 80 : 0 });
    throwIfAborted(signal);
    if (entry && (entry.deliveryType === 'cache' ||
        (entry.transferSize === 0 && positiveBytes(entry.encodedBodySize) && positiveBytes(entry.decodedBodySize)))) {
      throw new TestError('Browser memakai cache lokal untuk payload. Muat ulang halaman lalu ulangi tes.', 'CACHED_PAYLOAD');
    }
    const encoded = compressed ? encodedSize(entry, response, received) : { bytes: received, source: 'stream' };
    return {
      requestId, bytes: encoded.bytes ?? received, decodedBytes: received, encodedBytes: encoded.bytes,
      startedAt, endedAt, durationMs: endedAt - startedAt, headersMs: headersAt - startedAt,
      responseBodyMs: endedAt - headersAt, contentEncoding, byteSource: encoded.source,
      compressed, streaming, status: response.status || 200,
    };
  } catch (error) {
    throw requestError(error, signal?.aborted ? signal : scope.signal);
  } finally {
    if (reader) {
      if (!done) await reader.cancel().catch(() => {});
      reader.releaseLock();
    } else if (response?.body && !response.body.locked && !done) {
      await response.body.cancel().catch(() => {});
    }
    timing.dispose();
    scope.dispose();
  }
}

function transferDiagnostics(report, phaseStartedAt) {
  return {
    requestId: report.requestId, bytes: report.bytes, decodedBytes: report.decodedBytes,
    encodedBytes: report.encodedBytes, startMs: report.startedAt - phaseStartedAt,
    endMs: report.endedAt - phaseStartedAt, durationMs: report.durationMs,
    headersMs: report.headersMs, responseBodyMs: report.responseBodyMs,
    contentEncoding: report.contentEncoding, byteSource: report.byteSource, status: report.status,
  };
}

export async function measureDownload({
  signal, targetMs = 12_000, timeoutMs = 25_000,
  maxBytes = 256_000_000, maxRequests = 64, initialConcurrency = 2, maxConcurrency = 8,
  adaptive = true, warmup = true, resilient = false, onSample = () => {}, onProgress = () => {},
  onWarmup = () => {}, onConcurrencyChange = () => {}, onMeasuredStart = () => {},
} = {}) {
  throwIfAborted(signal);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || !Number.isSafeInteger(maxRequests) || maxRequests < 0 ||
      !Number.isFinite(targetMs) || targetMs <= 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0 ||
      !Number.isInteger(initialConcurrency) || initialConcurrency < 1 ||
      !Number.isInteger(maxConcurrency) || maxConcurrency < initialConcurrency || maxConcurrency > 8) {
    throw new TestError('Konfigurasi pengukuran download tidak valid.', 'INVALID_OPTIONS');
  }
  const sizes = resilient && warmup ? [...SMALL_PAYLOADS, ...DOWNLOAD_PAYLOADS] : DOWNLOAD_PAYLOADS;
  const pilotPayload = resilient && warmup ? SMALL_PAYLOADS[1] : DOWNLOAD_PAYLOADS[0];
  const makeTask = payload => ({ ...payload, url: cacheBust(payload.path) });
  const warmupResult = { bytes: 0, durationMs: 0, requests: 0, excluded: true, transfers: [] };
  let lastRequestMs = 0;
  let lastRequestBytes = 0;
  let streaming = true;
  let compressionDetected = false;
  const skipReason = !warmup ? 'disabled' : maxRequests < 2 ? 'request-budget'
    : maxBytes < pilotPayload.bytes * 2 ? 'data-budget' : null;
  if (skipReason) {
    warmupResult.reason = skipReason;
    onWarmup({ state: 'skipped', bytes: 0, durationMs: 0, requests: 0, reason: skipReason });
  } else {
    onWarmup({ state: 'started', bytes: 0, durationMs: 0, requests: 0 });
    throwIfAborted(signal);
    const task = makeTask(pilotPayload);
    const startedAt = performance.now();
    const report = await receivePayload(task, { signal, requestId: 0, startedAt }, timeoutMs);
    warmupResult.bytes = report.decodedBytes;
    warmupResult.durationMs = report.durationMs;
    warmupResult.requests = 1;
    warmupResult.transfers.push(transferDiagnostics(report, startedAt));
    lastRequestMs = report.durationMs;
    lastRequestBytes = report.decodedBytes;
    streaming = report.streaming;
    compressionDetected = report.compressed;
    onWarmup({ state: 'completed', bytes: report.decodedBytes, durationMs: report.durationMs, requests: 1 });
  }
  throwIfAborted(signal);

  let bytes = 0;
  let decodedBytes = 0;
  let encodedBytes = 0;
  let byteBasis = 'encoded-body';
  let phaseStartedAt = 0;
  let lastActivityAt = 0;
  let lastEmission = -Infinity;
  let lastSample = null;
  let lastProgress = -Infinity;
  let currentConcurrency = initialConcurrency;
  let concurrencyPeak = 0;
  let lastReport = null;
  const partials = new Map();
  const reports = [];

  const emit = (now, { force = false, resetPhase = false, final = false } = {}) => {
    if (!force && now - lastEmission < 200) return;
    let counted = bytes;
    let decoded = decodedBytes;
    for (const part of partials.values()) {
      decoded += part.decodedBytes;
      // Decoded chunks cannot reveal a compressed network body size.
      if (!part.compressed || byteBasis === 'decoded-body') counted += part.decodedBytes;
    }
    const durationMs = now - phaseStartedAt;
    if (counted <= 0 || durationMs <= 0) return;
    const activeRequests = final ? 0 : partials.size;
    if (!resetPhase && lastSample?.bytes === counted && lastSample.durationMs === durationMs &&
        lastSample.byteBasis === byteBasis && lastSample.activeRequests === activeRequests &&
        lastSample.requests === reports.length) return;
    const averageMbps = mbps(counted, durationMs);
    onSample({
      mbps: averageMbps, averageMbps, bytes: counted, decodedBytes: decoded, byteBasis,
      durationMs, requests: reports.length, requestBytes: lastReport?.bytes || 0,
      requestSize: lastReport?.decodedBytes || 0, streaming, compressed: compressionDetected,
      resetPhase, activeRequests,
      concurrency: currentConcurrency, concurrencyPeak,
    });
    lastSample = { bytes: counted, durationMs, byteBasis, activeRequests, requests: reports.length };
    lastEmission = now;
  };
  const progress = part => {
    partials.set(part.requestId, part);
    lastActivityAt = Math.max(lastActivityAt, part.now);
    compressionDetected ||= part.compressed;
    streaming &&= part.streaming;
    if (part.now - lastProgress >= 200) {
      onProgress({ decodedBytes: decodedBytes + [...partials.values()].reduce((total, value) => total + value.decodedBytes, 0),
        requestDecodedBytes: part.decodedBytes, requestSize: part.requestSize,
        requests: reports.length + partials.size, compressed: part.compressed, byteBasis,
        activeRequests: partials.size, concurrency: currentConcurrency });
      lastProgress = part.now;
    }
    throwIfAborted(signal);
    if (part.streaming) emit(part.now);
  };

  // Warm-up detects browsers that buffer complete responses: cap allocations.
  const slowLink = resilient && warmupResult.requests > 0 && lastRequestMs > 2000;
  const poolMax = slowLink ? 1 : streaming ? maxConcurrency : Math.min(2, maxConcurrency);
  const result = await runTransferPool({
    signal, targetMs, maxBytes: maxBytes - warmupResult.bytes,
    maxRequests: maxRequests - warmupResult.requests,
    initialConcurrency: Math.min(initialConcurrency, poolMax), maxConcurrency: poolMax, adaptive,
    onStart: ({ startedAt }) => { phaseStartedAt = startedAt; lastActivityAt = startedAt; onMeasuredStart(startedAt); },
    onConcurrencyChange: event => { currentConcurrency = event.concurrency; onConcurrencyChange(event); },
    chooseTask: ({ remainingBytes, requestIndex, elapsedMs }) => {
      if (resilient && warmupResult.requests) {
        const available = sizes.filter(item => item.bytes <= remainingBytes);
        const rate = lastRequestBytes / Math.max(1, lastRequestMs);
        // Grow from actual pilot rate; limit estimated duration on slower paths.
        const allowed = Math.max(4000, Math.min(lastRequestBytes * 8, rate * 4000 / Math.max(1, slowLink ? 1 : Math.min(2, poolMax))));
        const payload = available.filter(item => item.bytes <= allowed).at(-1) || available[0];
        return payload ? makeTask(payload) : null;
      }
      const preferred = DOWNLOAD_PAYLOADS[Math.min(requestIndex + warmupResult.requests, DOWNLOAD_PAYLOADS.length - 1)];
      const allowedMs = Math.min(timeoutMs * 0.65, Math.max(3000, targetMs - elapsedMs));
      const available = DOWNLOAD_PAYLOADS.filter(item => item.bytes <= preferred.bytes && item.bytes <= remainingBytes);
      const fitting = available.filter(item => !lastRequestMs || item.bytes / lastRequestBytes * lastRequestMs <= allowedMs);
      const payload = fitting.at(-1) || available[0];
      return payload ? makeTask(payload) : null;
    },
    transfer: (task, context) => {
      // Include requests still waiting for headers in live concurrency counts.
      partials.set(context.requestId, { decodedBytes: 0, requestSize: task.bytes, compressed: true });
      concurrencyPeak = Math.max(concurrencyPeak, partials.size);
      return receivePayload(task, context, timeoutMs, progress);
    },
    onTransfer: (report, state) => {
      partials.delete(report.requestId);
      let resetPhase = false;
      if (report.encodedBytes === null && byteBasis !== 'decoded-body') {
        byteBasis = 'decoded-body';
        bytes = decodedBytes;
        for (const earlier of reports) earlier.bytes = earlier.decodedBytes;
        resetPhase = true;
      }
      report.bytes = byteBasis === 'decoded-body' ? report.decodedBytes : report.encodedBytes;
      bytes += report.bytes;
      decodedBytes += report.decodedBytes;
      encodedBytes = encodedBytes === null || report.encodedBytes === null ? null : encodedBytes + report.encodedBytes;
      reports.push(report);
      lastReport = report;
      lastRequestMs = report.durationMs;
      lastRequestBytes = report.decodedBytes;
      lastActivityAt = Math.max(lastActivityAt, report.endedAt);
      concurrencyPeak = state.concurrencyPeak;
      emit(lastActivityAt, { force: resetPhase, resetPhase });
    },
  });
  throwIfAborted(signal);
  if (!bytes || !result.durationMs) throw new TestError('Tidak ada byte download yang berhasil diukur.', 'EMPTY_DOWNLOAD');
  concurrencyPeak = result.concurrencyPeak;
  emit(result.endedAt, { force: true, final: true });
  const transfers = result.transfers.map(report => transferDiagnostics(report, phaseStartedAt));
  return {
    value: mbps(bytes, result.durationMs), bytes, decodedBytes, encodedBytes, byteBasis,
    compressionDetected, durationMs: result.durationMs, requests: result.requests, streaming, transfers,
    shortMeasurement: result.durationMs < 3000, stopReason: result.stopReason,
    timingBasis: 'phase-wall-clock', concurrencyPeak: result.concurrencyPeak,
    concurrencyTimeline: result.concurrencyTimeline, warmup: warmupResult,
    totalTransferredBytes: decodedBytes + warmupResult.bytes,
    requestDurationSumMs: transfers.reduce((sum, transfer) => sum + transfer.durationMs, 0),
  };
}
