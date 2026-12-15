import { fetchJSON, median, sleep } from './utils.js';

export const MAX_LOADED_SAMPLES = 16;
export function summarizeLoadedLatency(samples) {
  const clean = Array.isArray(samples) ? samples.filter(v => Number.isFinite(v) && v > 0).slice(0, MAX_LOADED_SAMPLES) : [];
  return { value: clean.length >= 2 ? median(clean) : null, samples: clean };
}

// Probe only after the first measured transfer launches. Ignore probes that
// finish outside the measured interval; cancellation is not a latency sample.
export async function measureWithLoadedLatency(phase, measure, { signal, enabled = true, intervalMs = 750, timeoutMs = 3000, initialDelayMs = 150 } = {}) {
  if (!enabled) return { measurement: await measure(() => {}), latency: null };
  const scope = new AbortController();
  const abort = () => scope.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const records = [];
  let startedAt = null;
  let pending = null;
  const probe = async () => {
    try {
      await sleep(initialDelayMs, scope.signal);
      for (let i = 0; i < MAX_LOADED_SAMPLES && !scope.signal.aborted; i++) {
        const start = performance.now();
        try {
          const response = await fetchJSON(`/api/ping?loaded=${phase}`, { signal: scope.signal, timeoutMs });
          const end = performance.now();
          if (!scope.signal.aborted && response?.status === 'ok' && end > start) records.push({ value: end - start, end });
        } catch { /* Missing or failed probes never become fabricated samples. */ }
        if (i + 1 < MAX_LOADED_SAMPLES) await sleep(intervalMs, scope.signal);
      }
    } catch { /* Expected when a phase ends or the test is cancelled. */ }
  };
  let measurement;
  try {
    measurement = await measure(time => {
      if (startedAt !== null || scope.signal.aborted) return;
      startedAt = time;
      pending = probe();
    });
  } finally {
    scope.abort();
    await pending;
    signal?.removeEventListener('abort', abort);
  }
  const end = startedAt === null ? -Infinity : startedAt + measurement.durationMs;
  return { measurement, latency: summarizeLoadedLatency(records.filter(record => record.end <= end).map(record => record.value)) };
}
