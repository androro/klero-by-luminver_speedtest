import { createRequestScope, cacheBust, median, requestError, responseError, sleep, throwIfAborted, TestError } from './utils.js';

export async function measurePing({ signal, sampleCount = 9, timeoutMs = 6000, intervalMs = 120, onSample = () => {} } = {}) {
  const samples = [];
  // Request zero warms the connection/function and is deliberately excluded.
  for (let index = 0; index <= sampleCount; index += 1) {
    throwIfAborted(signal);
    const scope = createRequestScope(signal, timeoutMs);
    let response;
    try {
      const url = cacheBust('/api/ping');
      const started = performance.now();
      response = await fetch(url, { signal: scope.signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
      if (!response.ok) throw responseError(response);
      const raw = await response.text(); // Include the complete tiny HTTP response, not only its headers.
      const durationMs = performance.now() - started;
      throwIfAborted(scope.signal);
      let data;
      try { data = JSON.parse(raw); } catch { throw new TestError('Respons ping tidak valid.', 'INVALID_RESPONSE'); }
      if (data?.status !== 'ok' || !Number.isFinite(durationMs) || durationMs <= 0) {
        throw new TestError('Respons ping tidak valid.', 'INVALID_RESPONSE');
      }
      if (index > 0) samples.push(durationMs);
      onSample({ index, total: sampleCount, warmup: index === 0, rtt: durationMs, median: samples.length ? median(samples) : null });
    } catch (error) {
      if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
      throw requestError(error, scope.signal);
    } finally {
      scope.dispose();
    }
    if (index < sampleCount) await sleep(intervalMs, signal);
  }
  return { value: median(samples), samples, warmupDiscarded: true };
}
