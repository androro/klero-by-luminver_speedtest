import { locationSnapshot } from './location-context.js';
import { measureWithLoadedLatency } from './loaded-latency.js';
import { providerSnapshot, sanitizeNetwork, resolveNetworkAtStart } from './network-context.js';
import { measurePing } from './ping.js';
import { measureDownload } from './download.js';
import { measureUpload, createUploadPayload, UPLOAD_MAX_BYTES } from './upload.js';
import { abortError, calculateJitter, fetchJSON, TestError, throwIfAborted } from './utils.js';

export const PHASES = Object.freeze(['initializing', 'ping', 'jitter', 'download', 'upload', 'finalizing', 'completed']);

export const TEST_PROFILE = Object.freeze({
  download: Object.freeze({ targetMs: 12_000, maxBytes: 256_000_000, maxRequests: 64, initialConcurrency: 2, maxConcurrency: 8, adaptive: true, warmup: true }),
  upload: Object.freeze({ targetMs: 10_000, maxBytes: 256_000_000, maxRequests: 80, initialConcurrency: 4, maxConcurrency: 12, adaptive: true, warmup: true, sustained: true, calibrate: true }),
});

export const TEST_PROFILES = Object.freeze({
  standard: TEST_PROFILE,
  economy: Object.freeze({
    download: Object.freeze({ ...TEST_PROFILE.download, targetMs: 6_000, maxBytes: 32_000_000, maxRequests: 24 }),
    upload: Object.freeze({ ...TEST_PROFILE.upload, targetMs: 6_000, maxBytes: 16_000_000, maxRequests: 32, initialConcurrency: 2, maxConcurrency: 4, calibrate: false }),
  }),
  performance: Object.freeze({
    download: Object.freeze({ ...TEST_PROFILE.download, maxBytes: 640_000_000, maxRequests: 128 }),
    upload: Object.freeze({ ...TEST_PROFILE.upload, maxBytes: 640_000_000, maxRequests: 176, maxConcurrency: 16 }),
  }),
});

function cleanInfo(data) {
  if (!data || data.status !== 'ok' || !data.server) throw new TestError('Informasi server tidak valid.', 'INVALID_RESPONSE');
  const text = (value, max) => typeof value === 'string' ? value.slice(0, max) : null;
  return {
    server: {
      name: text(data.server.name, 100) || 'Server pengujian',
      region: text(data.server.region, 32),
      platform: data.server.platform === 'vercel' ? 'vercel' : data.server.platform === 'local' ? 'local' : 'unknown',
    },
    client: {
      ip: text(data.client?.ip, 64), isp: text(data.client?.isp, 160),
      asn: typeof data.client?.asn === 'string' && /^AS[0-9]{1,10}$/.test(data.client.asn) ? data.client.asn : null,
      country: text(data.client?.country, 80),
      location: data.client?.location?.source === 'vercel-ip' ? { city: text(data.client.location.city, 100), region: text(data.client.location.region, 3), countryCode: text(data.client.location.countryCode, 2), source: 'vercel-ip' } : null,
      lookupStatus: ['ok', 'not-configured', 'no-public-ip', 'unavailable'].includes(data.client?.lookupStatus)
        ? data.client.lookupStatus : 'unavailable',
    },
    limits: { uploadMaxBytes: Number.isSafeInteger(data.limits?.uploadMaxBytes) && data.limits.uploadMaxBytes > 0
      ? Math.min(data.limits.uploadMaxBytes, UPLOAD_MAX_BYTES) : UPLOAD_MAX_BYTES },
  };
}

// Shared validation and request timeout for the idle preview and the test itself.
export async function fetchConnectionInfo({ signal, timeoutMs = 6000 } = {}) {
  return cleanInfo(await fetchJSON('/api/info', { signal, timeoutMs }));
}

export class SpeedtestController extends EventTarget {
  #session = null;
  #state = 'idle';

  constructor(options = {}) {
    super();
    // Options exist for deterministic integration tests; the UI selects one bounded profile per session.
    this.options = options;
  }

  get running() { return this.#session !== null; }
  get state() { return this.#state; }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  transition(state, progress, extra = {}) {
    this.#state = state;
    this.emit('statechange', { state, progress, ...extra });
  }

  cancel(reason = 'Pengujian dibatalkan.') {
    if (!this.#session || this.#session.controller.signal.aborted) return false;
    this.#session.controller.abort(abortError(reason));
    return true;
  }

  async start(profileName = 'standard', network = null) {
    if (this.running) throw new TestError('Satu pengujian sedang berjalan.', 'BUSY');
    if (!Object.hasOwn(TEST_PROFILES, profileName)) throw new TestError('Profil tidak valid.', 'INVALID_OPTIONS');
    const profile = TEST_PROFILES[profileName];
    let networkAtStart = sanitizeNetwork(network);
    const session = { controller: new AbortController(), started: performance.now(), timestamp: new Date().toISOString() };
    this.#session = session;
    const signal = session.controller.signal;
    const timer = setTimeout(() => session.controller.abort(new TestError(
      'Pengujian melewati batas 10 menit. Tidak ada hasil lengkap yang disimpan.', 'SESSION_TIMEOUT'
    )), this.options.sessionTimeoutMs ?? 600_000);
    let payload = null;
    let result = null;
    let failed = null;
    let cancelled = false;
    const notes = [];
    const warn = message => { notes.push(message); this.emit('warning', { message }); };

    try {
      this.transition('initializing', 0);
      let info = {
        server: { name: 'Server pengujian', region: null, platform: 'unknown' },
        client: { ip: null, isp: null }, limits: { uploadMaxBytes: UPLOAD_MAX_BYTES },
      };
      try {
        info = await fetchConnectionInfo({ signal, timeoutMs: this.options.infoTimeoutMs ?? 6000 });
      } catch (error) {
        throwIfAborted(signal);
        warn(`Informasi koneksi tidak tersedia: ${error.message}`);
      }
      throwIfAborted(signal);
      networkAtStart = resolveNetworkAtStart(networkAtStart, info.client);
      this.emit('info', { ...info, network: networkAtStart });
      payload = createUploadPayload(info.limits.uploadMaxBytes);
      throwIfAborted(signal);

      this.transition('ping', 5);
      const ping = await measurePing({
        timeoutMs: 30_000, ...this.options.ping, signal,
        onSample: sample => {
          this.emit('pingprogress', sample);
          this.transition('ping', 5 + sample.index / sample.total * 15);
          if (!sample.warmup) this.emit('metric', { name: 'ping', value: sample.median, details: { sampleCount: sample.index, provisional: true } });
        },
      });
      this.emit('metric', { name: 'ping', value: ping.value, details: { sampleCount: ping.samples.length, samples: ping.samples } });

      this.transition('jitter', 22);
      throwIfAborted(signal);
      const jitter = calculateJitter(ping.samples);
      this.emit('metric', { name: 'jitter', value: jitter, details: { sampleCount: ping.samples.length } });

      const sample = (phase, data) => {
        throwIfAborted(signal);
        const time = (performance.now() - session.started) / 1000;
        this.emit('sample', { phase, time, ...data });
        this.emit('metric', { name: phase, value: data.averageMbps, details: { ...data, provisional: true } });
      };
      const throughputWarmup = (phase, data) => {
        throwIfAborted(signal);
        this.emit('throughputwarmup', { phase, ...data });
      };
      const concurrencyChange = (phase, data) => {
        throwIfAborted(signal);
        this.emit('concurrencychange', { phase, ...data });
      };
      const durationNote = (phase, measurement) => {
        if (measurement.shortMeasurement) {
          warn(`Durasi ${phase} kurang dari 3 detik; hasil singkat lebih sensitif terhadap overhead. Buka rincian transfer untuk melihat durasi dan alasan pengukuran berhenti.`);
        } else if (measurement.stopReason === 'data-budget') {
          warn(`Batas payload ${phase} tercapai. Hasil memakai durasi transfer aktual yang tercantum pada rincian, bukan asumsi durasi target.`);
        } else if (measurement.stopReason === 'request-budget') {
          warn(`Batas jumlah request ${phase} tercapai. Hasil memakai durasi transfer aktual.`);
        }
      };

      this.transition('download', 25);
      const { measurement: download, latency: downloadLatency } = await measureWithLoadedLatency('download', onMeasuredStart => measureDownload({
        ...profile.download, resilient: true, timeoutMs: 60_000, ...this.options.download, signal, onMeasuredStart,
        onSample: data => sample('download', data),
        onWarmup: data => throughputWarmup('download', data),
        onConcurrencyChange: data => concurrencyChange('download', data),
        onProgress: data => {
          throwIfAborted(signal);
          this.emit('downloadprogress', data);
        },
      }), { signal, enabled: this.options.loadedLatency === true, timeoutMs: 15_000 });
      this.emit('loadedlatency', { phase: 'download', latency: downloadLatency });
      this.emit('metric', { name: 'download', value: download.value, details: download });
      if (!download.streaming) warn('Browser memakai pembacaan download penuh; grafik diperbarui setelah tiap file selesai.');
      if (download.compressionDetected) warn('CDN mengompresi payload download; titik kecepatan untuk file terkompresi diperbarui setelah file selesai.');
      if (download.byteBasis === 'decoded-body') warn('Ukuran body terkompresi tidak tersedia untuk sebagian request. Seluruh hasil download memakai payload setelah dekompresi (throughput aplikasi), sehingga tidak menunjukkan jumlah byte yang dikirim melalui jaringan.');
      durationNote('download', download);

      this.transition('upload', 60);
      const { measurement: upload, latency: uploadLatency } = await measureWithLoadedLatency('upload', onMeasuredStart => measureUpload({
        ...profile.upload, resilient: true, timeoutMs: 60_000, ...this.options.upload, signal, onMeasuredStart, payload, maxRequestBytes: info.limits.uploadMaxBytes,
        onSample: data => sample('upload', data),
        onWarmup: data => throughputWarmup('upload', data),
        onConcurrencyChange: data => concurrencyChange('upload', data),
        onActivity: data => this.emit('uploadactivity', data),
      }), { signal, enabled: this.options.loadedLatency === true, timeoutMs: 15_000 });
      this.emit('loadedlatency', { phase: 'upload', latency: uploadLatency });
      this.emit('metric', { name: 'upload', value: upload.value, details: upload });
      durationNote('upload', upload);

      this.transition('finalizing', 95);
      throwIfAborted(signal);
      result = {
        id: globalThis.crypto?.randomUUID?.() || `test-${Date.now()}`,
        timestamp: session.timestamp,
        download: download.value, upload: upload.value, ping: ping.value, jitter,
        server: info.server,
        network: networkAtStart, provider: providerSnapshot(info.client), location: locationSnapshot(info.client),
        details: {
          download, upload, pingSamples: ping.samples,
          ...(this.options.loadedLatency === true ? { loadedLatency: { download: downloadLatency, upload: uploadLatency } } : {}),
          elapsedMs: performance.now() - session.started, warmupDiscarded: true,
          method: 'http-rtt-and-sustained-http-v4', profile: profileName,
        },
        notes,
      };
    } catch (error) {
      const reason = signal.aborted ? signal.reason : error;
      if (reason?.name === 'AbortError') cancelled = true;
      else failed = reason instanceof TestError ? reason : new TestError(reason?.message || 'Pengujian gagal. Silakan coba lagi.', 'TEST_FAILED');
    } finally {
      clearTimeout(timer);
      // Every request/reader has already settled in its own finally block here.
      payload = null;
      this.#session = null;
    }

    if (cancelled) {
      this.transition('cancelled', 0, { message: signal.reason?.message || 'Pengujian dibatalkan.' });
      return null;
    }
    if (failed) {
      const phase = this.#state;
      this.transition('error', 0, { message: failed.message, failedPhase: phase });
      this.emit('failure', { error: failed, phase });
      throw failed;
    }
    this.transition('completed', 100);
    this.emit('complete', { result });
    return result;
  }
}
