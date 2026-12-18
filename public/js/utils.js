import { t, locale } from './i18n.js';
// Timing is always monotonic; wall-clock dates are used only for result labels.
export class TestError extends Error {
  constructor(message, code = 'TEST_FAILED', status = null) {
    super(message);
    this.name = 'TestError';
    this.code = code;
    this.status = status;
  }
}

export function mbps(bytes, durationMs) {
  if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(durationMs) || durationMs <= 0) {
    throw new RangeError('Bytes must be non-negative and durationMs must be positive.');
  }
  return (bytes * 8) / (durationMs * 1000);
}

export function median(values) {
  if (!Array.isArray(values) || !values.length || values.some(v => !Number.isFinite(v) || v < 0)) {
    throw new RangeError('At least one finite, non-negative sample is required.');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Mean absolute difference of consecutive HTTP RTTs, in acquisition order.
// This is HTTP RTT variation, not IP packet-delay variation or packet loss.
export function calculateJitter(values) {
  if (!Array.isArray(values) || values.length < 2 || values.some(v => !Number.isFinite(v) || v < 0)) {
    throw new RangeError('At least two finite, non-negative RTT samples are required.');
  }
  let difference = 0;
  for (let i = 1; i < values.length; i += 1) difference += Math.abs(values[i] - values[i - 1]);
  return difference / (values.length - 1);
}

export function abortError(message = t('Pengujian dibatalkan.')) {
  return new DOMException(message, 'AbortError');
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw signal.reason || abortError();
}

export function createRequestScope(parentSignal, timeoutMs = 20_000) {
  const controller = new AbortController();
  let timer;
  let disposed = false;
  const touch = () => {
    if (disposed || controller.signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new TestError(
      t('Tidak ada respons atau aktivitas transfer dalam batas waktu.'), 'TIMEOUT'
    )), timeoutMs);
  };
  const abort = () => {
    clearTimeout(timer);
    controller.abort(parentSignal.reason || abortError());
  };
  if (parentSignal?.aborted) abort();
  else {
    parentSignal?.addEventListener('abort', abort, { once: true });
    touch();
  }
  return {
    signal: controller.signal,
    touch,
    dispose() {
      disposed = true;
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', abort);
    },
  };
}

export function sleep(ms, signal) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(signal.reason || abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

let requestSequence = 0;
export function cacheBust(path) {
  requestSequence += 1;
  const nonce = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${requestSequence}`;
  return `${path}${path.includes('?') ? '&' : '?'}request=${encodeURIComponent(nonce)}`;
}

export function responseError(response) {
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'));
    return new TestError(`Terlalu banyak request. ${seconds > 0 ? `Tunggu sekitar ${seconds} detik lalu coba lagi.` : t('Tunggu satu menit lalu coba lagi.')}`, 'RATE_LIMIT', 429);
  }
  if (response.status === 413) return new TestError(t('Server menolak ukuran payload upload (HTTP 413).'), 'PAYLOAD_LIMIT', 413);
  return new TestError(`Endpoint pengujian merespons HTTP ${response.status}. Periksa konfigurasi server.`, 'HTTP_ERROR', response.status);
}

export function requestError(error, signal) {
  if (signal?.aborted) return signal.reason || abortError();
  if (error instanceof TestError || error?.name === 'AbortError') return error;
  return new TestError(t('Transfer jaringan gagal. Periksa koneksi dan ketersediaan endpoint, lalu coba lagi.'), 'NETWORK');
}

export async function fetchJSON(path, { signal, timeoutMs = 6000, ...options } = {}) {
  const scope = createRequestScope(signal, timeoutMs);
  let response;
  try {
    throwIfAborted(scope.signal);
    response = await fetch(cacheBust(path), {
      cache: 'no-store', credentials: 'same-origin', redirect: 'error', ...options, signal: scope.signal,
    });
    if (!response.ok) throw responseError(response);
    const data = await response.json();
    throwIfAborted(scope.signal);
    return data;
  } catch (error) {
    if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
    throw requestError(error, scope.signal);
  } finally {
    scope.dispose();
  }
}

const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export function formatNumber(value) {
  return Number.isFinite(value) && value >= 0 ? numbers.format(value) : '—';
}

export function formatBytes(value) {
  return Number.isFinite(value) ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value / 1_000_000)} MB` : '—';
}

export function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(date);
}
