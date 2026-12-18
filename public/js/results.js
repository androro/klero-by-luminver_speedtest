import { t, translateNote } from './i18n.js';
import { sanitizeLocation, locationLabel } from './location-context.js';
import { summarizeLoadedLatency } from './loaded-latency.js';
import { sanitizeNetwork, sanitizeProvider, networkLabel, providerLabel } from './network-context.js';
import { qualityScores, QUALITY_LABELS } from './quality.js';
import { formatBytes, formatDate, formatNumber } from './utils.js';

export const HISTORY_KEY = 'lumin-speedtest:history:v1';
export const MAX_HISTORY = 20;
export const PARALLEL_METHOD = 'http-rtt-and-adaptive-parallel-http-v3';
export const SUSTAINED_METHOD = 'http-rtt-and-sustained-http-v4';
export const isParallelMethod = method => method === PARALLEL_METHOD || method === SUSTAINED_METHOD;
const MAX_TRANSFERS = 176;
const MAX_HISTORY_CHARS = 2_000_000;

function storageOrNull(storage) {
  try { return storage ?? globalThis.localStorage ?? null; } catch { return null; }
}

function safeString(value, max = 160) { return typeof value === 'string' ? value.slice(0, max) : null; }
const isNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isByteCount = value => Number.isSafeInteger(value) && value >= 0;
const BYTE_BASES = new Set(['encoded-body', 'decoded-body']);
const BYTE_SOURCES = new Set(['stream', 'resource-timing', 'content-length', 'decoded-fallback']);

function cleanDownloadAudit(detail) {
  // Version 1 records have no compression metadata. Keep them readable as recorded.
  if (detail.byteBasis === undefined) return {};
  if (!BYTE_BASES.has(detail.byteBasis) || !isByteCount(detail.decodedBytes) ||
      !(detail.encodedBytes === null || isByteCount(detail.encodedBytes))) return null;
  const measuredBytes = detail.byteBasis === 'decoded-body' ? detail.decodedBytes : detail.encodedBytes;
  if (measuredBytes === null || measuredBytes !== detail.bytes) return null;
  return {
    byteBasis: detail.byteBasis, decodedBytes: detail.decodedBytes, encodedBytes: detail.encodedBytes,
    compressionDetected: detail.compressionDetected === true,
  };
}

function cleanTransfer(transfer, byteBasis, parallel = false) {
  if (!transfer || !isNumber(transfer.bytes) || !isNumber(transfer.durationMs)) return null;
  let clean = { bytes: transfer.bytes, durationMs: transfer.durationMs };
  if (parallel) {
    if (!isByteCount(transfer.bytes) || transfer.durationMs <= 0 ||
        !Number.isSafeInteger(transfer.requestId) || transfer.requestId < 0 ||
        !isNumber(transfer.startMs) || !isNumber(transfer.endMs) || transfer.endMs < transfer.startMs ||
        Math.abs(transfer.endMs - transfer.startMs - transfer.durationMs) > 1 ||
        !isNumber(transfer.headersMs) || transfer.headersMs > transfer.durationMs + 1 || transfer.status !== 200) return null;
    clean = {
      ...clean, requestId: transfer.requestId, startMs: transfer.startMs, endMs: transfer.endMs,
      headersMs: transfer.headersMs, status: 200,
    };
    for (const key of ['bodyMs', 'responseBodyMs', 'serverReadMs']) {
      if (transfer[key] !== undefined) {
        if (!isNumber(transfer[key])) return null;
        clean[key] = transfer[key];
      }
    }
  }
  if (!byteBasis) return clean;
  if (!isByteCount(transfer.decodedBytes) || !(transfer.encodedBytes === null || isByteCount(transfer.encodedBytes)) ||
      !BYTE_SOURCES.has(transfer.byteSource) || typeof transfer.contentEncoding !== 'string' || !transfer.contentEncoding.length) return null;
  const measuredBytes = byteBasis === 'decoded-body' ? transfer.decodedBytes : transfer.encodedBytes;
  if (measuredBytes === null || measuredBytes !== transfer.bytes) return null;
  return {
    ...clean, decodedBytes: transfer.decodedBytes, encodedBytes: transfer.encodedBytes,
    contentEncoding: safeString(transfer.contentEncoding, 80), byteSource: transfer.byteSource,
  };
}

// Exact integral of overlapping, completed request intervals. Includes all
// measured gaps; ACK latency is not subtracted from final throughput.
export function transferActivity(detail) {
  const events = detail.transfers.flatMap(t => [[t.startMs, 1], [t.endMs, -1]])
    .sort((a, b) => a[0] - b[0]);
  let previous = 0, active = 0, idleMs = 0, area = 0;
  for (const [time, delta] of events) {
    const span = Math.max(0, time - previous);
    area += active * span;
    if (!active) idleMs += span;
    active += delta;
    previous = time;
  }
  idleMs += Math.max(0, detail.durationMs - previous);
  return { averageActive: area / detail.durationMs, idleMs,
    meanPayloadBytes: detail.bytes / detail.requests };
}

function cleanParallelAudit(detail, phase, transfers, sustained) {
  const maxParallel = sustained && phase === 'upload' ? 16 : 8;
  const maxWarmup = sustained && phase === 'upload' ? 3 : 1;
  const maxTransfers = sustained ? (phase === 'download' ? 128 : MAX_TRANSFERS) : 80;
  if (detail.timingBasis !== 'phase-wall-clock' || !isByteCount(detail.bytes) || detail.durationMs <= 0 ||
      !Number.isSafeInteger(detail.requests) || detail.requests < 1 || detail.requests > maxTransfers ||
      !Number.isInteger(detail.concurrencyPeak) || detail.concurrencyPeak < 1 || detail.concurrencyPeak > maxParallel ||
      !isNumber(detail.requestDurationSumMs) || !isByteCount(detail.totalTransferredBytes) ||
      transfers.length !== detail.requests || transfers.some(transfer => transfer === null || transfer.endMs > detail.durationMs + 1)) return null;
  const totalBytes = transfers.reduce((sum, transfer) => sum + transfer.bytes, 0);
  const totalRequestMs = transfers.reduce((sum, transfer) => sum + transfer.durationMs, 0);
  if (totalBytes !== detail.bytes || Math.abs(totalRequestMs - detail.requestDurationSumMs) > 1 ||
      new Set(transfers.map(transfer => transfer.requestId)).size !== transfers.length) return null;
  const warmup = detail.warmup;
  if (!warmup || warmup.excluded !== true || !isByteCount(warmup.bytes) || !isNumber(warmup.durationMs) ||
      !Number.isInteger(warmup.requests) || warmup.requests < 0 || warmup.requests > maxWarmup ||
      !Array.isArray(warmup.transfers) || warmup.transfers.length !== warmup.requests) return null;
  const warmupTransfers = warmup.transfers.map(transfer => cleanTransfer(transfer,
    phase === 'download' ? (transfer?.byteSource === 'decoded-fallback' ? 'decoded-body' : 'encoded-body') : undefined, true));
  if (warmupTransfers.some(transfer => transfer === null)) return null;
  if (warmup.requests === 0 && (warmup.bytes !== 0 || warmup.durationMs !== 0)) return null;
  if (warmup.requests > 0 && (warmup.bytes <= 0 || warmup.durationMs <= 0 ||
      warmupTransfers.some(t => t.endMs > warmup.durationMs + 1) ||
      new Set(warmupTransfers.map(t => t.requestId)).size !== warmup.requests ||
      warmupTransfers.reduce((sum, t) => sum + (phase === 'download' ? t.decodedBytes : t.bytes), 0) !== warmup.bytes)) return null;
  const payloadBytes = phase === 'download' ? detail.decodedBytes : detail.bytes;
  if (!isByteCount(payloadBytes) || detail.totalTransferredBytes !== payloadBytes + warmup.bytes) return null;
  const timeline = detail.concurrencyTimeline;
  if (!Array.isArray(timeline) || timeline.length > 16) return null;
  const concurrencyTimeline = [];
  for (const point of timeline) {
    if (!point || !isNumber(point.atMs) || !Number.isInteger(point.concurrency) || point.concurrency < 1 || point.concurrency > maxParallel ||
        typeof point.reason !== 'string' || point.atMs < (concurrencyTimeline.at(-1)?.atMs ?? 0)) return null;
    concurrencyTimeline.push({ atMs: point.atMs, concurrency: point.concurrency, reason: point.reason.slice(0, 64) });
  }
  return {
    timingBasis: 'phase-wall-clock', concurrencyPeak: detail.concurrencyPeak, concurrencyTimeline,
    requestDurationSumMs: detail.requestDurationSumMs, totalTransferredBytes: detail.totalTransferredBytes,
    warmup: {
      bytes: warmup.bytes, durationMs: warmup.durationMs, requests: warmup.requests, excluded: true,
      ...(typeof warmup.reason === 'string' ? { reason: warmup.reason.slice(0, 64) } : {}),
      transfers: warmupTransfers,
    },
  };
}

export function validateResult(value) {
  if (!value || typeof value !== 'object' || !['download', 'upload', 'ping', 'jitter'].every(key => isNumber(value[key])) ||
      typeof value.timestamp !== 'string' || !Number.isFinite(Date.parse(value.timestamp)) ||
      typeof value.id !== 'string' || !value.id.length || value.id.length > 120) return null;
  const result = {
    id: value.id, timestamp: new Date(value.timestamp).toISOString(),
    download: value.download, upload: value.upload, ping: value.ping, jitter: value.jitter,
    server: {
      name: safeString(value.server?.name, 100) || t('Server pengujian'),
      region: safeString(value.server?.region, 32),
      platform: ['vercel', 'local'].includes(value.server?.platform) ? value.server.platform : 'unknown',
    },
    notes: Array.isArray(value.notes) ? value.notes.filter(note => typeof note === 'string').slice(0, 8).map(note => note.slice(0, 400)) : [],
  };
  // Legacy records do not gain invented historical metadata.
  if (value.network !== undefined) result.network = sanitizeNetwork(value.network);
  if (value.provider !== undefined) result.provider = sanitizeProvider(value.provider);
  if (value.location !== undefined) result.location = sanitizeLocation(value.location);
  // Keep audit data, but deliberately never persist the public IP or arbitrary objects.
  result.details = {};
  const parallel = isParallelMethod(value.details?.method);
  const sustained = value.details?.method === SUSTAINED_METHOD;
  for (const phase of ['download', 'upload']) {
    const detail = value.details?.[phase];
    if (detail && isNumber(detail.bytes) && isNumber(detail.durationMs)) {
      const audit = phase === 'download' ? cleanDownloadAudit(detail) : {};
      if (audit === null) return null;
      const transfers = Array.isArray(detail.transfers)
        ? detail.transfers.slice(0, MAX_TRANSFERS).map(transfer => cleanTransfer(transfer, audit.byteBasis, parallel)) : [];
      if ((audit.byteBasis || parallel) && transfers.some(transfer => transfer === null)) return null;
      const parallelAudit = parallel ? cleanParallelAudit(detail, phase, transfers, sustained) : {};
      if (parallelAudit === null) return null;
      if (parallel && Math.abs(value[phase] - detail.bytes * 8 / detail.durationMs / 1000) > Math.max(0.000001, value[phase] * 0.00000001)) return null;
      result.details[phase] = {
        bytes: detail.bytes, durationMs: detail.durationMs,
        requests: Number.isSafeInteger(detail.requests) && detail.requests >= 0 ? detail.requests : 0,
        shortMeasurement: detail.shortMeasurement === true,
        stopReason: safeString(detail.stopReason, 32),
        ...(phase === 'download' ? { streaming: detail.streaming !== false } : {}),
        ...audit, ...parallelAudit, transfers: transfers.filter(Boolean),
        ...(sustained ? { activity: transferActivity({ ...detail, transfers }) } : {}),
      };
    } else if (parallel) return null;
  }
  if (value.details?.loadedLatency && typeof value.details.loadedLatency === 'object') {
    result.details.loadedLatency = Object.fromEntries(['download', 'upload'].map(phase => [phase, summarizeLoadedLatency(value.details.loadedLatency[phase]?.samples)]));
  }
  result.details.pingSamples = Array.isArray(value.details?.pingSamples) ? value.details.pingSamples.filter(isNumber).slice(0, 20) : [];
  result.details.elapsedMs = isNumber(value.details?.elapsedMs) ? value.details.elapsedMs : null;
  result.details.warmupDiscarded = value.details?.warmupDiscarded === true;
  if (sustained) {
    if (!['standard', 'economy', 'performance'].includes(value.details.profile)) return null;
    result.details.profile = value.details.profile;
  }
  result.details.method = parallel ? value.details.method
    : value.details?.method === 'http-rtt-and-sequential-http-throughput-v2'
      ? 'http-rtt-and-sequential-http-throughput-v2' : 'http-rtt-and-sequential-http-throughput-v1';
  return result;
}

export function loadHistory(storage) {
  const target = storageOrNull(storage);
  if (!target) return { items: [], warning: t('Penyimpanan browser tidak tersedia. Hasil tetap bisa disalin pada sesi ini.') };
  try {
    const raw = target.getItem(HISTORY_KEY);
    if (!raw) return { items: [], warning: null };
    if (raw.length > MAX_HISTORY_CHARS) throw new Error('History is too large.');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Invalid history.');
    const items = parsed.map(validateResult).filter(Boolean).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, MAX_HISTORY);
    return { items, warning: items.length < Math.min(parsed.length, MAX_HISTORY) ? t('Sebagian riwayat tidak valid dan tidak ditampilkan.') : null };
  } catch {
    return { items: [], warning: t('Riwayat tidak dapat dibaca. Anda tetap bisa melakukan pengujian; hapus riwayat untuk mereset data lokal.') };
  }
}

export function saveResult(result, storage) {
  const clean = validateResult(result);
  if (!clean) return { items: loadHistory(storage).items, warning: t('Hasil tidak lengkap sehingga tidak disimpan.') };
  const target = storageOrNull(storage);
  const items = [clean, ...loadHistory(target).items.filter(item => item.id !== clean.id)].slice(0, MAX_HISTORY);
  try {
    if (!target) throw new Error('Unavailable storage.');
    const serialized = JSON.stringify(items);
    if (serialized.length > MAX_HISTORY_CHARS) throw new Error('History is too large.');
    target.setItem(HISTORY_KEY, serialized);
    return { items, warning: null };
  } catch {
    return { items, warning: t('Hasil selesai, tetapi tidak dapat disimpan di browser. Salin hasil sebelum menutup halaman.') };
  }
}

export function clearHistory(storage) {
  try {
    const target = storageOrNull(storage);
    if (!target) throw new Error('Unavailable storage.');
    target.removeItem(HISTORY_KEY);
    return { items: [], warning: null };
  } catch {
    return { ...loadHistory(storage), warning: t('Riwayat tidak dapat dihapus. Periksa izin penyimpanan browser.') };
  }
}

export function formatResultText(result) {
  const byteBasis = result.details?.download?.byteBasis;
  const applicationThroughput = byteBasis === 'decoded-body';
  const parallel = isParallelMethod(result.details?.method);
  const lines = [
    'KLERO by LuminVer',
    `${t('Waktu:')} ${formatDate(result.timestamp)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
    `Download${applicationThroughput ? t(' (throughput aplikasi)') : ''}: ${formatNumber(result.download)} Mbps`,
    ...(byteBasis === 'encoded-body'
      ? [t('Basis download: byte body HTTP sebelum dekompresi; tidak mencakup header atau overhead transport.')]
      : applicationThroughput
        ? [t('Basis download: byte payload setelah dekompresi. Ukuran body terkompresi tidak tersedia untuk sebagian request; seluruh fase memakai basis payload.')] : []),
    `Upload: ${formatNumber(result.upload)} Mbps`,
    `Ping HTTP (median): ${formatNumber(result.ping)} ms`,
    `Jitter HTTP (${t('rata-rata')} |ΔRTT|): ${formatNumber(result.jitter)} ms`,
    ...(result.details?.loadedLatency ? ['download', 'upload'].map(phase => `${phase === 'download' ? 'Download' : 'Upload'} latency: ${Number.isFinite(result.details.loadedLatency[phase]?.value) ? formatNumber(result.details.loadedLatency[phase].value) + ' ms' : t('Tidak tersedia')}`) : []),
    `${t('Jenis koneksi saat mulai:')} ${result.network ? networkLabel(result.network) : t('Tidak tercatat')}`,
    `Provider: ${result.provider ? providerLabel(result.provider) : t('Tidak tercatat')}`,
    `${t('Lokasi perkiraan:')} ${locationLabel(result.location)}`,
    `Server: ${t(result.server?.name) || t('Tidak tersedia')}${result.server?.region ? ` / ${result.server.region}` : ''}`,
    parallel
      ? t('Metode: request HTTP paralel adaptif. Total byte dihitung terhadap satu interval bersama, dari request terukur pertama sampai respons terakhir selesai. Warm-up tidak masuk hasil.')
      : t('Metode: transfer HTTP berurutan; waktu request sampai seluruh respons diterima.'),
    t('Hasil menggambarkan jalur ke endpoint ini, bukan kapasitas absolut koneksi.'),
  ];
  if (parallel) {
    for (const phase of ['download', 'upload']) {
      const detail = result.details?.[phase];
      if (!detail) continue;
      const warmup = detail.warmup;
      lines.push(`${t('Rincian')} ${phase}: ${formatNumber(detail.durationMs / 1000)} ${t('s terukur,')} ${detail.requests} ${t('request, puncak')} ${detail.concurrencyPeak} ${t('request bersamaan. Pemanasan:')} ${formatBytes(warmup?.bytes || 0)} / ${formatNumber((warmup?.durationMs || 0) / 1000)} ${t('s, di luar hasil. Total payload termasuk pemanasan:')} ${formatBytes(detail.totalTransferredBytes)}.`);
    }
    if (result.details?.profile) lines.push(`${t('Profil:')} ${result.details.profile}.`);
    if (result.details?.method === SUSTAINED_METHOD) {
      const a = transferActivity(result.details.upload);
      lines.push(`${t('Aktivitas upload:')} ${t('rata-rata')} ${formatNumber(a.averageActive)} ${t('request aktif')}; idle ${formatNumber(a.idleMs / 1000)} s; ${t('rata-rata')} payload ${formatBytes(a.meanPayloadBytes)}.`);
    }
    lines.push(t('Request bersamaan dapat memakai koneksi HTTP yang sama; jumlah request bukan jumlah koneksi TCP.'));
  }
  const scores = qualityScores(result);
  if (scores) lines.push(`${t('Estimasi kualitas KLERO:')} ${Object.entries(scores).map(([key, score]) => `${({browsing:'Browsing',gaming:'Gaming',streaming:'Streaming',videoCall:'Video call'})[key]} ${score}/5 (${QUALITY_LABELS[score]})`).join(' · ')}. ${t('Bukan pengujian aplikasi langsung.')}`);
  if (result.notes?.length) lines.push(`${t('Catatan:')} ${result.notes.map(translateNote).join(' ')}`);
  return lines.join('\n');
}

export function formatDiagnosticsJSON(result) {
  const clean = validateResult(result);
  if (!clean) throw new Error(t('Rincian pengukuran tidak valid sehingga tidak dapat disalin.'));
  return JSON.stringify(clean, null, 2);
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText && globalThis.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* Try a user-gesture fallback. */ }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.className = 'copy-helper';
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-label', t('Hasil pengujian untuk disalin'));
  document.body.append(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } finally { textarea.remove(); }
  if (!copied) throw new Error(t('Browser menolak clipboard. Izinkan akses clipboard atau gunakan HTTPS.'));
}

export function formatPublicResultText(result) {
  const latency = phase => Number.isFinite(result.details?.loadedLatency?.[phase]?.value) ? `${formatNumber(result.details.loadedLatency[phase].value)} ms` : t('Tidak tersedia');
  const scores = qualityScores(result);
  return [
    'KLERO by LuminVer', `${t('Waktu:')} ${formatDate(result.timestamp)}`,
    `Download${result.details?.download?.byteBasis === 'decoded-body' ? t(' aplikasi') : ''}: ${formatNumber(result.download)} Mbps`,
    `Upload: ${formatNumber(result.upload)} Mbps`, `Ping: ${formatNumber(result.ping)} ms`, `Jitter: ${formatNumber(result.jitter)} ms`,
    `Download latency: ${latency('download')}`, `Upload latency: ${latency('upload')}`,
    `${t('Jenis koneksi:')} ${result.network ? networkLabel(result.network) : t('Tidak tercatat')}`,
    `Provider: ${result.provider ? providerLabel(result.provider) : t('Tidak tercatat')}`,
    `${t('Lokasi perkiraan:')} ${locationLabel(result.location)}`,
    `Server: ${t(result.server?.name) || t('Tidak tersedia')}${result.server?.region ? ' / ' + result.server.region : ''}`,
    ...(scores ? [`${t('Estimasi kualitas:')} Browsing ${scores.browsing}/5 · Gaming ${scores.gaming}/5 · Streaming ${scores.streaming}/5 · Video call ${scores.videoCall}/5`] : []),
    ...(result.server?.platform === 'local' ? [t('Pengujian lokal, bukan koneksi internet.')] : []),
  ].join('\n');
}
export function copyResult(result) { return copyText(formatPublicResultText(result)); }
export function copyDiagnostics(result) { return copyText(formatDiagnosticsJSON(result)); }
