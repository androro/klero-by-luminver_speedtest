import { throwIfAborted } from './utils.js';

// Observe before fetch so a full global Resource Timing buffer cannot lose the
// entry. A unique cache-busted URL identifies exactly one transfer.
export function observeResourceTiming(url) {
  let name = String(url);
  try { name = new URL(url, globalThis.location?.href).href; } catch { /* Relative URL in non-browser tests. */ }
  let entry = null;
  let observer = null;
  let pending = null;
  let disposed = false;

  const capture = entries => {
    for (const item of entries || []) {
      if (item?.name === name && (!item.entryType || item.entryType === 'resource')) entry = item;
    }
    if (entry) pending?.(entry);
  };
  try {
    if (typeof globalThis.PerformanceObserver === 'function') {
      observer = new PerformanceObserver(list => capture(list.getEntries()));
      observer.observe({ type: 'resource' });
    }
  } catch {
    observer?.disconnect();
    observer = null;
  }

  const read = () => {
    try { capture(observer?.takeRecords()); } catch { /* Optional browser API. */ }
    if (!entry) {
      try { capture(globalThis.performance?.getEntriesByName?.(name, 'resource')); } catch { /* Timing may be restricted. */ }
    }
    return entry;
  };

  return {
    async finish(signal, { waitMs = 80 } = {}) {
      throwIfAborted(signal);
      if (disposed) return null;
      if (read()) return entry;
      if (!observer && typeof globalThis.performance?.getEntriesByName !== 'function') return null;
      // The timing report may arrive in a task after body completion. This wait
      // is outside the measured interval, bounded, and follows cancellation.
      return new Promise((resolve, reject) => {
        let timer;
        const settle = (value, error) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          pending = null;
          if (error) reject(error); else resolve(value);
        };
        const onAbort = () => settle(null, signal.reason || new DOMException('Pengujian dibatalkan.', 'AbortError'));
        pending = value => settle(value);
        signal?.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => settle(read()), Math.min(100, Math.max(0, waitMs)));
        if (signal?.aborted) onAbort();
      });
    },
    dispose() {
      disposed = true;
      observer?.disconnect();
      observer = null;
      pending?.(null);
    },
  };
}
