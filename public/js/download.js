import { createRequestScope, cacheBust, mbps, requestError, responseError, throwIfAborted, TestError } from './utils.js';
import { observeResourceTiming } from './resource-timing.js';

export const DOWNLOAD_PAYLOADS = Object.freeze([
  { bytes: 1_000_000, path: '/assets/payloads/1mb.bin' },
  { bytes: 5_000_000, path: '/assets/payloads/5mb.bin' },
  { bytes: 10_000_000, path: '/assets/payloads/10mb.bin' },
]);

const positiveBytes = value => Number.isSafeInteger(value) && value > 0;

function contentLength(response) {
  const value = response.headers.get('Content-Length')?.trim();
  if (!value || !/^\d+$/.test(value)) return null;
  const bytes = Number(value);
  return positiveBytes(bytes) ? bytes : null;
}

function encodedSize(entry, response, decodedBytes) {
  // transferSize includes header overhead and is not a body-byte count.
  // Ignore entries whose decoded size disagrees with the verified payload.
  if (positiveBytes(entry?.encodedBodySize) &&
      (entry.decodedBodySize === undefined || entry.decodedBodySize === 0 || entry.decodedBodySize === decodedBytes)) {
    return { bytes: entry.encodedBodySize, source: 'resource-timing' };
  }
  const length = contentLength(response);
  return length === null ? { bytes: null, source: 'decoded-fallback' }
    : { bytes: length, source: 'content-length' };
}

export async function measureDownload({
  signal, targetMs = 12_000, timeoutMs = 25_000,
  maxBytes = 96_000_000, maxRequests = 24, onSample = () => {}, onProgress = () => {},
} = {}) {
  let bytes = 0;
  let decodedBytes = 0;
  let encodedBytes = 0;
  let byteBasis = 'encoded-body';
  let compressionDetected = false;
  let durationMs = 0;
  let requests = 0;
  let streaming = true;
  let lastRequestMs = 0;
  let lastRequestBytes = 0;
  let lastSampleBytes = 0;
  let lastSampleMs = 0;
  let lastEmission = -Infinity;
  let lastProgress = -Infinity;
  const transfers = [];

  // The budget always uses the verified decoded payload. Encoded body bytes
  // can be smaller (or slightly larger) and must not bypass the logical budget.
  while (requests < maxRequests && decodedBytes < maxBytes && durationMs < targetMs) {
    throwIfAborted(signal);
    let payload = DOWNLOAD_PAYLOADS[Math.min(requests, DOWNLOAD_PAYLOADS.length - 1)];
    if (lastRequestMs > 0) {
      const expectedMs = payload.bytes / lastRequestBytes * lastRequestMs;
      if (expectedMs > Math.min(timeoutMs * 0.65, Math.max(3000, targetMs - durationMs))) payload = DOWNLOAD_PAYLOADS[0];
    }
    const remaining = maxBytes - decodedBytes;
    if (payload.bytes > remaining) {
      payload = [...DOWNLOAD_PAYLOADS].reverse().find(item => item.bytes <= remaining);
      if (!payload) break;
    }

    const scope = createRequestScope(signal, timeoutMs);
    const url = cacheBust(payload.path);
    const timing = observeResourceTiming(url);
    let response;
    let reader;
    let done = false;
    let received = 0;
    let started = 0;
    let compressed = false;

    const progress = (now, force = false) => {
      if (!force && now - lastProgress < 200) return;
      onProgress({
        decodedBytes: decodedBytes + received, requestDecodedBytes: received,
        requestSize: payload.bytes, requests: requests + 1, compressed, byteBasis,
      });
      lastProgress = now;
    };
    const emit = (now, requestBytes, { force = false, resetPhase = false } = {}) => {
      if (!force && now - lastEmission < 200) return;
      const activeMs = durationMs + now - started;
      const totalBytes = bytes + requestBytes;
      const deltaBytes = totalBytes - lastSampleBytes;
      const deltaMs = activeMs - lastSampleMs;
      if (deltaBytes <= 0 || deltaMs <= 0) return;
      onSample({
        mbps: mbps(deltaBytes, deltaMs), averageMbps: mbps(totalBytes, activeMs),
        bytes: totalBytes, decodedBytes: decodedBytes + received, byteBasis,
        durationMs: activeMs, requests: requests + 1,
        requestBytes, requestSize: payload.bytes, streaming, compressed, resetPhase,
      });
      lastSampleBytes = totalBytes;
      lastSampleMs = activeMs;
      lastEmission = now;
    };

    try {
      throwIfAborted(scope.signal);
      started = performance.now(); // Includes HTTP overhead and time to first byte.
      response = await fetch(url, { signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
      if (!response.ok) throw responseError(response);
      const type = response.headers.get('Content-Type') || '';
      const contentEncoding = (response.headers.get('Content-Encoding') || 'identity').trim().toLowerCase() || 'identity';
      compressed = contentEncoding !== 'identity';
      compressionDetected ||= compressed;
      if (!type.toLowerCase().startsWith('application/octet-stream')) {
        throw new TestError('File download tidak tersedia sebagai payload biner. Periksa routing static assets.', 'INVALID_PAYLOAD');
      }
      if (response.body?.getReader) {
        reader = response.body.getReader();
        while (true) {
          throwIfAborted(scope.signal);
          const chunk = await reader.read();
          if (chunk.done) { done = true; break; }
          received += chunk.value.byteLength;
          if (received > payload.bytes) throw new TestError('Ukuran file download melebihi ukuran yang diharapkan.', 'INVALID_PAYLOAD');
          const now = performance.now();
          progress(now);
          throwIfAborted(scope.signal);
          // Fetch exposes decoded chunks. Never manufacture encoded progress
          // from a guessed compression ratio; wait for the completed response.
          if (!compressed) emit(now, received);
        }
      } else {
        streaming = false;
        const buffer = await response.arrayBuffer();
        received = buffer.byteLength;
        done = true;
      }
      const ended = performance.now(); // Freeze timing before metadata reporting.
      throwIfAborted(scope.signal);
      if (received !== payload.bytes || ended <= started) {
        throw new TestError('Payload download tidak lengkap atau durasi tidak valid. Hasil tidak disimpan.', 'INCOMPLETE_DOWNLOAD');
      }
      progress(ended, true);
      throwIfAborted(scope.signal);
      scope.dispose(); // No body remains; metadata wait follows the parent signal.
      const entry = await timing.finish(signal, { waitMs: compressed ? 80 : 0 });
      throwIfAborted(signal);
      // CDN hits still cross the network. Reject only a browser-local cache hit
      // supported by this request's matching Resource Timing metadata.
      if (entry && (entry.deliveryType === 'cache' ||
          (entry.transferSize === 0 && positiveBytes(entry.encodedBodySize) && positiveBytes(entry.decodedBodySize)))) {
        throw new TestError('Browser memakai cache lokal untuk payload. Muat ulang halaman lalu ulangi tes.', 'CACHED_PAYLOAD');
      }
      const encoded = compressed ? encodedSize(entry, response, received) : { bytes: received, source: 'stream' };
      let resetPhase = false;
      if (encoded.bytes === null && byteBasis !== 'decoded-body') {
        // Rebase all earlier requests too: one numerator definition per phase.
        byteBasis = 'decoded-body';
        bytes = decodedBytes;
        for (const transfer of transfers) transfer.bytes = transfer.decodedBytes;
        lastSampleBytes = bytes;
        lastSampleMs = durationMs;
        resetPhase = true;
      }
      const requestBytes = byteBasis === 'decoded-body' ? received : encoded.bytes;
      emit(ended, requestBytes, { force: true, resetPhase });
      throwIfAborted(signal);
      lastRequestMs = ended - started;
      lastRequestBytes = received;
      bytes += requestBytes;
      decodedBytes += received;
      encodedBytes = encodedBytes === null || encoded.bytes === null ? null : encodedBytes + encoded.bytes;
      durationMs += lastRequestMs;
      requests += 1;
      transfers.push({
        bytes: requestBytes, decodedBytes: received, encodedBytes: encoded.bytes,
        durationMs: lastRequestMs, contentEncoding, byteSource: encoded.source,
      });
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
  throwIfAborted(signal);
  if (!bytes || !durationMs) throw new TestError('Tidak ada byte download yang berhasil diukur.', 'EMPTY_DOWNLOAD');
  return {
    value: mbps(bytes, durationMs), bytes, decodedBytes, encodedBytes, byteBasis,
    compressionDetected, durationMs, requests, streaming, transfers,
    shortMeasurement: durationMs < 3000,
    stopReason: durationMs >= targetMs ? 'duration' : requests >= maxRequests ? 'request-budget' : 'data-budget',
  };
}
