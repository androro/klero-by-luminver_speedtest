import { abortError, TestError, throwIfAborted } from './utils.js';

// Concurrent Fetch requests may share one HTTP/2 or HTTP/3 connection.
// Reserve logical bytes before launch; use one clock for overlapping requests.
export async function runTransferPool({
  signal, targetMs, maxBytes, maxRequests,
  initialConcurrency = 2, maxConcurrency = 8, adaptive = true,
  chooseTask, transfer, onStart = () => {}, onTransfer = () => {},
  onConcurrencyChange = () => {}, onActivity = () => {}, tuningMode = 'classic',
} = {}) {
  if (!Number.isFinite(targetMs) || targetMs <= 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0 ||
      !Number.isSafeInteger(maxRequests) || maxRequests < 0 ||
      !Number.isInteger(initialConcurrency) || initialConcurrency < 1 ||
      !Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 16 ||
      initialConcurrency > maxConcurrency || typeof chooseTask !== 'function' || typeof transfer !== 'function') {
    throw new TestError('Konfigurasi transfer tidak valid.', 'INVALID_OPTIONS');
  }
  throwIfAborted(signal);
  const controller = new AbortController();
  const active = new Set();
  const transfers = [];
  const concurrencyTimeline = [];
  let firstError = null;
  let startedAt = null;
  let endedAt = null;
  let reservedBytes = 0;
  let launched = 0;
  let concurrency = initialConcurrency;
  let concurrencyPeak = 0;
  let stopReason = null;
  let completedPayloadBytes = 0;
  let windowStart = 0;
  let windowBytes = 0;
  let windowRequests = 0;
  let previousRate = null;
  const sustained = tuningMode === 'sustained';
  let tuningFinished = !adaptive || initialConcurrency === maxConcurrency;
  let probeBaseline = null;
  let probePreviousConcurrency = initialConcurrency;

  const fail = error => {
    firstError ||= error;
    if (!controller.signal.aborted) controller.abort(firstError);
  };
  const onAbort = () => fail(signal.reason || abortError());
  signal?.addEventListener('abort', onAbort, { once: true });
  const state = (activeRequests = active.size) => ({
    startedAt, endedAt, durationMs: startedAt === null || endedAt === null ? 0 : endedAt - startedAt,
    requests: transfers.length, activeRequests, concurrency, concurrencyPeak,
    transfers, reservedBytes, stopReason,
  });
  const recordConcurrency = (now, reason) => {
    const event = { atMs: Math.max(0, now - startedAt), concurrency, reason };
    concurrencyTimeline.push(event);
    onConcurrencyChange(event);
  };
  const tune = now => {
    if (tuningFinished || now - startedAt >= targetMs) return;
    const elapsed = now - windowStart;
    const completed = transfers.length - windowRequests;
    if (elapsed < (sustained ? 1000 : 750) || completed < (sustained ? Math.max(2, Math.ceil(concurrency / 2)) : concurrency)) return;
    const rate = (completedPayloadBytes - windowBytes) / elapsed;
    let reason;
    if (sustained) {
      // Compare completed bytes in a full observation window. Probe only one
      // bounded step at a time; even at the cap, evaluate the last probe.
      if (probeBaseline !== null && rate < probeBaseline * 0.8) {
        concurrency = probePreviousConcurrency;
        reason = 'backoff';
        tuningFinished = true;
      } else if (probeBaseline !== null && rate < probeBaseline * 1.05) {
        tuningFinished = true;
      } else if (concurrency < maxConcurrency) {
        probeBaseline = rate;
        probePreviousConcurrency = concurrency;
        concurrency = Math.min(maxConcurrency, concurrency * 2);
        reason = 'probe';
      } else tuningFinished = true;
      if (reason) recordConcurrency(now, reason);
      windowStart = now;
      windowBytes = completedPayloadBytes;
      windowRequests = transfers.length;
      return;
    }
    if (previousRate === null) {
      concurrency = Math.min(maxConcurrency, concurrency * 2);
      reason = 'probe';
    } else {
      const gain = previousRate > 0 ? rate / previousRate : 0;
      if (gain < 0.8) {
        concurrency = Math.max(initialConcurrency, Math.floor(concurrency / 2));
        reason = 'backoff';
        tuningFinished = true;
      } else if (gain >= 1.08 && concurrency < maxConcurrency) {
        concurrency = Math.min(maxConcurrency, concurrency * 2);
        reason = 'improved';
      } else tuningFinished = true;
    }
    if (reason) recordConcurrency(now, reason);
    previousRate = rate;
    windowStart = now;
    windowBytes = completedPayloadBytes;
    windowRequests = transfers.length;
    if (concurrency === maxConcurrency) tuningFinished = true;
  };
  const launch = task => {
    const requestId = ++launched;
    reservedBytes += task.bytes;
    const requestStartedAt = performance.now();
    if (startedAt === null) {
      startedAt = requestStartedAt;
      windowStart = startedAt;
      onStart({ startedAt });
      recordConcurrency(startedAt, 'initial');
    }
    concurrencyPeak = Math.max(concurrencyPeak, active.size + 1);
    let pending;
    pending = Promise.resolve().then(async () => {
      try {
        throwIfAborted(controller.signal);
        const report = await transfer(task, { signal: controller.signal, requestId, startedAt: requestStartedAt });
        throwIfAborted(controller.signal);
        if (!report || !Number.isFinite(report.startedAt) || !Number.isFinite(report.endedAt) ||
            report.endedAt <= report.startedAt || !Number.isFinite(report.bytes) || report.bytes <= 0) {
          throw new TestError('Laporan transfer tidak valid.', 'INVALID_TRANSFER');
        }
        report.requestId = requestId;
        transfers.push(report);
        endedAt = endedAt === null ? report.endedAt : Math.max(endedAt, report.endedAt);
        completedPayloadBytes += task.bytes;
        onTransfer(report, state(active.size - 1));
        throwIfAborted(controller.signal);
        tune(performance.now());
      } catch (error) {
        fail(error);
      } finally {
        active.delete(pending);
        if (!controller.signal.aborted) {
          try { onActivity(state()); } catch (error) { fail(error); }
        }
      }
    });
    active.add(pending);
    onActivity(state());
  };
  try {
    while (true) {
      throwIfAborted(controller.signal);
      while (!stopReason && active.size < concurrency) {
        throwIfAborted(controller.signal);
        const elapsedMs = startedAt === null ? 0 : performance.now() - startedAt;
        if (startedAt !== null && elapsedMs >= targetMs) stopReason = 'duration';
        else if (launched >= maxRequests) stopReason = 'request-budget';
        else if (reservedBytes >= maxBytes) stopReason = 'data-budget';
        if (stopReason) break;
        const task = chooseTask({ remainingBytes: maxBytes - reservedBytes, requestIndex: launched,
          completed: transfers.length, elapsedMs, concurrency });
        if (!task) { stopReason = 'data-budget'; break; }
        if (!Number.isSafeInteger(task.bytes) || task.bytes <= 0 || task.bytes > maxBytes - reservedBytes) {
          throw new TestError('Reservasi payload melewati batas data.', 'INVALID_PAYLOAD_BUDGET');
        }
        launch(task);
      }
      if (!active.size) break;
      await Promise.race(active);
    }
  } catch (error) {
    fail(error);
  } finally {
    // Do not release a session until every started stream/timeout is cleaned up.
    await Promise.allSettled([...active]);
    signal?.removeEventListener('abort', onAbort);
  }
  if (firstError) throw firstError;
  throwIfAborted(signal);
  transfers.sort((a, b) => a.requestId - b.requestId);
  return { ...state(0), concurrencyTimeline };
}
