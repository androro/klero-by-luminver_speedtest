import { createRequestScope, cacheBust, mbps, requestError, responseError, throwIfAborted, TestError } from './utils.js';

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

export async function measureUpload({
  signal, payload, maxRequestBytes = UPLOAD_MAX_BYTES,
  targetMs = 10_000, timeoutMs = 25_000, maxBytes = 32_000_000,
  maxRequests = 40, onSample = () => {},
} = {}) {
  if (!(payload instanceof Blob) || payload.size < 1) throw new TestError('Payload upload belum siap.', 'INVALID_PAYLOAD');
  const limit = Math.min(UPLOAD_MAX_BYTES, maxRequestBytes, payload.size);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TestError('Batas upload server tidak valid.', 'INVALID_RESPONSE');
  let size = Math.min(250_000, limit);
  let bytes = 0;
  let durationMs = 0;
  let requests = 0;
  const transfers = [];

  while (requests < maxRequests && bytes < maxBytes && durationMs < targetMs) {
    throwIfAborted(signal);
    size = Math.min(size, maxBytes - bytes);
    // Blob slicing and URL generation do not belong in the timed interval.
    const body = payload.slice(0, size, 'application/octet-stream');
    const url = cacheBust('/api/upload');
    const scope = createRequestScope(signal, timeoutMs);
    let response;
    try {
      throwIfAborted(scope.signal);
      const started = performance.now();
      response = await fetch(url, {
        method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' },
        signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
      });
      if (!response.ok) throw responseError(response);
      const raw = await response.text();
      const elapsed = performance.now() - started;
      throwIfAborted(scope.signal);
      let data;
      try { data = JSON.parse(raw); } catch { throw new TestError('Konfirmasi upload server tidak valid.', 'INVALID_RESPONSE'); }
      if (data.status !== 'ok' || !Number.isSafeInteger(data.receivedBytes) || data.receivedBytes !== size || elapsed <= 0) {
        throw new TestError('Jumlah byte yang dikonfirmasi server tidak sesuai payload. Hasil tidak disimpan.', 'UPLOAD_MISMATCH');
      }
      bytes += data.receivedBytes;
      durationMs += elapsed;
      requests += 1;
      transfers.push({ bytes: data.receivedBytes, durationMs: elapsed });
      // Fetch has no portable received-by-server progress callback. Emit only ACKed data.
      onSample({
        mbps: mbps(data.receivedBytes, elapsed), averageMbps: mbps(bytes, durationMs),
        bytes, durationMs, requests, requestBytes: data.receivedBytes, requestSize: size,
      });
      // Aim for ~0.8 s acknowledgements and grow by at most 4x per request.
      const proposed = Math.round((size / elapsed * 800) / 1000) * 1000;
      size = Math.min(limit, size * 4, Math.max(Math.min(64_000, limit), proposed));
    } catch (error) {
      if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
      throw requestError(error, scope.signal);
    } finally {
      scope.dispose();
    }
  }
  throwIfAborted(signal);
  if (!bytes || !durationMs) throw new TestError('Tidak ada byte upload yang dikonfirmasi server.', 'EMPTY_UPLOAD');
  return {
    value: mbps(bytes, durationMs), bytes, durationMs, requests, transfers,
    shortMeasurement: durationMs < 3000,
    stopReason: durationMs >= targetMs ? 'duration' : requests >= maxRequests ? 'request-budget' : 'data-budget',
  };
}
