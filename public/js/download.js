import { createRequestScope, cacheBust, mbps, requestError, responseError, throwIfAborted, TestError } from './utils.js';

export const DOWNLOAD_PAYLOADS = Object.freeze([
  { bytes: 1_000_000, path: '/assets/payloads/1mb.bin' },
  { bytes: 5_000_000, path: '/assets/payloads/5mb.bin' },
  { bytes: 10_000_000, path: '/assets/payloads/10mb.bin' },
]);

export async function measureDownload({
  signal, targetMs = 12_000, timeoutMs = 25_000,
  maxBytes = 96_000_000, maxRequests = 24, onSample = () => {},
} = {}) {
  let bytes = 0;
  let durationMs = 0;
  let requests = 0;
  let streaming = true;
  let lastRequestMs = 0;
  let lastRequestBytes = 0;
  let lastSampleBytes = 0;
  let lastSampleMs = 0;
  let lastEmission = -Infinity;
  const transfers = [];

  while (requests < maxRequests && bytes < maxBytes && durationMs < targetMs) {
    throwIfAborted(signal);
    let payload = DOWNLOAD_PAYLOADS[Math.min(requests, DOWNLOAD_PAYLOADS.length - 1)];
    // Do not jump to a payload that the previous transfer predicts will time out.
    if (lastRequestMs > 0) {
      const expectedMs = payload.bytes / lastRequestBytes * lastRequestMs;
      if (expectedMs > Math.min(timeoutMs * 0.65, Math.max(3000, targetMs - durationMs))) {
        payload = DOWNLOAD_PAYLOADS[0];
      }
    }
    const remaining = maxBytes - bytes;
    if (payload.bytes > remaining) {
      payload = [...DOWNLOAD_PAYLOADS].reverse().find(item => item.bytes <= remaining);
      if (!payload) break;
    }

    const scope = createRequestScope(signal, timeoutMs);
    let response;
    let reader;
    let done = false;
    let received = 0;
    let started = 0;
    const emit = (now, force = false) => {
      if (!force && now - lastEmission < 200) return;
      const activeMs = durationMs + now - started;
      const totalBytes = bytes + received;
      const deltaBytes = totalBytes - lastSampleBytes;
      const deltaMs = activeMs - lastSampleMs;
      if (deltaBytes <= 0 || deltaMs <= 0) return;
      onSample({
        mbps: mbps(deltaBytes, deltaMs), averageMbps: mbps(totalBytes, activeMs),
        bytes: totalBytes, durationMs: activeMs, requests: requests + 1,
        requestBytes: received, requestSize: payload.bytes, streaming,
      });
      lastSampleBytes = totalBytes;
      lastSampleMs = activeMs;
      lastEmission = now;
    };

    try {
      throwIfAborted(scope.signal);
      const url = cacheBust(payload.path);
      started = performance.now(); // Before fetch: includes HTTP overhead and time to first byte.
      response = await fetch(url, { signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
      if (!response.ok) throw responseError(response);
      const type = response.headers.get('Content-Type') || '';
      const encoding = response.headers.get('Content-Encoding');
      if (!type.toLowerCase().startsWith('application/octet-stream')) {
        throw new TestError('File download tidak tersedia sebagai payload biner. Periksa routing static assets.', 'INVALID_PAYLOAD');
      }
      if (encoding && encoding.toLowerCase() !== 'identity') {
        throw new TestError('Payload dikompresi oleh server. Pengukuran dihentikan agar jumlah byte tidak menyesatkan.', 'COMPRESSED_PAYLOAD');
      }
      if (response.body?.getReader) {
        reader = response.body.getReader();
        while (true) {
          throwIfAborted(scope.signal);
          const chunk = await reader.read();
          if (chunk.done) { done = true; break; }
          received += chunk.value.byteLength;
          if (received > payload.bytes) throw new TestError('Ukuran file download melebihi ukuran yang diharapkan.', 'INVALID_PAYLOAD');
          emit(performance.now());
        }
      } else {
        streaming = false;
        const buffer = await response.arrayBuffer();
        received = buffer.byteLength;
        done = true;
      }
      const ended = performance.now();
      throwIfAborted(scope.signal);
      if (received !== payload.bytes || ended <= started) {
        throw new TestError('Payload download tidak lengkap atau durasi tidak valid. Hasil tidak disimpan.', 'INCOMPLETE_DOWNLOAD');
      }
      emit(ended, true);
      lastRequestMs = ended - started;
      lastRequestBytes = received;
      bytes += received;
      durationMs += lastRequestMs;
      requests += 1;
      transfers.push({ bytes: received, durationMs: lastRequestMs });
    } catch (error) {
      throw requestError(error, scope.signal);
    } finally {
      // The linked signal stays active until the response body has fully settled.
      if (reader) {
        if (!done) await reader.cancel().catch(() => {});
        reader.releaseLock();
      } else if (response?.body && !response.body.locked && !done) {
        await response.body.cancel().catch(() => {});
      }
      scope.dispose();
    }
  }
  throwIfAborted(signal);
  if (!bytes || !durationMs) throw new TestError('Tidak ada byte download yang berhasil diukur.', 'EMPTY_DOWNLOAD');
  return {
    value: mbps(bytes, durationMs), bytes, durationMs, requests, streaming, transfers,
    shortMeasurement: durationMs < 3000,
    stopReason: durationMs >= targetMs ? 'duration' : requests >= maxRequests ? 'request-budget' : 'data-budget',
  };
}
