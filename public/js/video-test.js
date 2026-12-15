export const LEVELS = Object.freeze([360, 720, 1080, 1440, 2160]);
export const STARTUP_LIMIT_MS = 5000;
export const BUFFER_LIMIT_MS = 500;
export function qualifies(result) {
  return result.completed && result.height === result.resolution && Number.isFinite(result.startupMs) && result.startupMs <= STARTUP_LIMIT_MS && result.bufferMs <= BUFFER_LIMIT_MS;
}
export function summarizeVideo(results) {
  const best = results.filter(qualifies).at(-1) || null;
  const sample = best || results.at(-1) || null;
  return { resolution: best?.resolution ?? null, sample, results };
}

// A real playback trial; use media events, not estimated Mbps. The caller owns
// the video element and aborts when leaving the page or switching tabs.
export function playTrial(video, resolution, { signal, onProgress = () => {}, timeoutMs = 45_000, now = () => performance.now() } = {}) {
  if (!LEVELS.includes(resolution)) return Promise.reject(new Error('Resolusi tidak valid.'));
  if (signal?.aborted) return Promise.reject(new DOMException('Dibatalkan', 'AbortError'));
  return new Promise((resolve, reject) => {
    let done = false, startupMs = null, waitingAt = null, bufferMs = 0, bufferCount = 0, height = 0;
    let timer;
    const started = now();
    const listeners = [];
    const listen = (name, callback) => { video.addEventListener(name, callback); listeners.push([name, callback]); };
    const closeWait = () => {
      if (waitingAt !== null) {
        const elapsed = Math.max(0, now() - waitingAt);
        if (elapsed >= 250) { bufferMs += elapsed; bufferCount++; }
        waitingAt = null;
      }
    };
    const snapshot = () => ({ resolution, height, startupMs, bufferMs: bufferMs + (waitingAt === null ? 0 : Math.max(0, now() - waitingAt)), bufferCount, progress: video.duration > 0 ? Math.min(1, video.currentTime / video.duration) : 0 });
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      for (const [name, callback] of listeners) video.removeEventListener(name, callback);
      video.pause(); video.removeAttribute('src'); video.load();
    };
    const finish = (completed, reason) => {
      if (done) return; done = true;
      closeWait(); height = video.videoHeight || height;
      const result = { resolution, height, startupMs, bufferMs, bufferCount, completed, reason };
      cleanup(); resolve(result);
    };
    const abort = () => { if (done) return; done = true; cleanup(); reject(new DOMException('Dibatalkan', 'AbortError')); };
    listen('playing', () => {
      if (startupMs === null) startupMs = Math.max(0, now() - started);
      height = video.videoHeight || height; closeWait(); onProgress(snapshot());
    });
    listen('waiting', () => { if (startupMs !== null && !video.ended && waitingAt === null) waitingAt = now(); onProgress(snapshot()); });
    listen('timeupdate', () => onProgress(snapshot()));
    listen('ended', () => finish(true, 'completed'));
    listen('error', () => finish(false, 'media-error'));
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => finish(false, 'timeout'), timeoutMs);
    video.muted = true; video.playsInline = true; video.preload = 'none';
    video.src = `/assets/video/${resolution}.mp4?t=${crypto.randomUUID()}`;
    try { Promise.resolve(video.play()).catch(() => finish(false, 'playback-blocked')); }
    catch { finish(false, 'playback-blocked'); }
  });
}

export async function runVideoTest(video, { signal, onLevel = () => {}, onProgress = () => {}, trial = playTrial } = {}) {
  const results = [];
  for (const resolution of LEVELS) {
    if (signal?.aborted) throw new DOMException('Dibatalkan', 'AbortError');
    onLevel(resolution);
    const result = await trial(video, resolution, { signal, onProgress });
    results.push(result);
    // A failed level is the limit of this ascending test, not a claim about all videos.
    if (!qualifies(result)) break;
  }
  return summarizeVideo(results);
}
