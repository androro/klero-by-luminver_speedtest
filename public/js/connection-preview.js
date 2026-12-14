// Owns only the small idle metadata request, never any measurement transfer.
export function createConnectionPreview({ load, onLoading, onInfo, onError }) {
  let active = null;
  function refresh() {
    if (active) return active.promise;
    const controller = new AbortController();
    const request = { controller, promise: null };
    active = request;
    request.promise = Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      onLoading();
      try {
        const info = await load({ signal: controller.signal });
        if (active === request && !controller.signal.aborted) onInfo(info);
      } catch (error) {
        if (active === request && !controller.signal.aborted) onError(error);
      } finally {
        if (active === request) active = null;
      }
    });
    return request.promise;
  }
  function cancel() {
    if (!active) return Promise.resolve();
    const request = active;
    active = null; // Ignore even a late response from a loader that does not honor abort.
    request.controller.abort();
    return request.promise;
  }
  return { refresh, cancel };
}
