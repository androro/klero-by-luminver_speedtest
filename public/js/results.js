import { formatDate, formatNumber } from './utils.js';

export const HISTORY_KEY = 'lumin-speedtest:history:v1';
export const MAX_HISTORY = 20;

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

function cleanTransfer(transfer, byteBasis) {
  if (!transfer || !isNumber(transfer.bytes) || !isNumber(transfer.durationMs)) return null;
  const clean = { bytes: transfer.bytes, durationMs: transfer.durationMs };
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

export function validateResult(value) {
  if (!value || typeof value !== 'object' || !['download', 'upload', 'ping', 'jitter'].every(key => isNumber(value[key])) ||
      typeof value.timestamp !== 'string' || !Number.isFinite(Date.parse(value.timestamp)) ||
      typeof value.id !== 'string' || !value.id.length || value.id.length > 120) return null;
  const result = {
    id: value.id, timestamp: new Date(value.timestamp).toISOString(),
    download: value.download, upload: value.upload, ping: value.ping, jitter: value.jitter,
    server: {
      name: safeString(value.server?.name, 100) || 'Server pengujian',
      region: safeString(value.server?.region, 32),
      platform: ['vercel', 'local'].includes(value.server?.platform) ? value.server.platform : 'unknown',
    },
    notes: Array.isArray(value.notes) ? value.notes.filter(note => typeof note === 'string').slice(0, 8).map(note => note.slice(0, 400)) : [],
  };
  // Keep audit data, but deliberately never persist the public IP or arbitrary objects.
  result.details = {};
  for (const phase of ['download', 'upload']) {
    const detail = value.details?.[phase];
    if (detail && isNumber(detail.bytes) && isNumber(detail.durationMs)) {
      const audit = phase === 'download' ? cleanDownloadAudit(detail) : {};
      if (audit === null) return null;
      const transfers = Array.isArray(detail.transfers)
        ? detail.transfers.slice(0, 40).map(transfer => cleanTransfer(transfer, audit.byteBasis)) : [];
      if (audit.byteBasis && transfers.some(transfer => transfer === null)) return null;
      result.details[phase] = {
        bytes: detail.bytes, durationMs: detail.durationMs,
        requests: Number.isSafeInteger(detail.requests) && detail.requests >= 0 ? detail.requests : 0,
        shortMeasurement: detail.shortMeasurement === true,
        stopReason: safeString(detail.stopReason, 32),
        ...(phase === 'download' ? { streaming: detail.streaming !== false } : {}),
        ...audit, transfers: transfers.filter(Boolean),
      };
    }
  }
  result.details.pingSamples = Array.isArray(value.details?.pingSamples) ? value.details.pingSamples.filter(isNumber).slice(0, 20) : [];
  result.details.elapsedMs = isNumber(value.details?.elapsedMs) ? value.details.elapsedMs : null;
  result.details.warmupDiscarded = value.details?.warmupDiscarded === true;
  result.details.method = value.details?.method === 'http-rtt-and-sequential-http-throughput-v2'
    ? 'http-rtt-and-sequential-http-throughput-v2' : 'http-rtt-and-sequential-http-throughput-v1';
  return result;
}

export function loadHistory(storage) {
  const target = storageOrNull(storage);
  if (!target) return { items: [], warning: 'Penyimpanan browser tidak tersedia. Hasil tetap bisa disalin pada sesi ini.' };
  try {
    const raw = target.getItem(HISTORY_KEY);
    if (!raw) return { items: [], warning: null };
    if (raw.length > 500_000) throw new Error('History is too large.');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Invalid history.');
    const items = parsed.map(validateResult).filter(Boolean).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, MAX_HISTORY);
    return { items, warning: items.length < Math.min(parsed.length, MAX_HISTORY) ? 'Sebagian riwayat tidak valid dan tidak ditampilkan.' : null };
  } catch {
    return { items: [], warning: 'Riwayat tidak dapat dibaca. Anda tetap bisa melakukan pengujian; hapus riwayat untuk mereset data lokal.' };
  }
}

export function saveResult(result, storage) {
  const clean = validateResult(result);
  if (!clean) return { items: loadHistory(storage).items, warning: 'Hasil tidak lengkap sehingga tidak disimpan.' };
  const target = storageOrNull(storage);
  const items = [clean, ...loadHistory(target).items.filter(item => item.id !== clean.id)].slice(0, MAX_HISTORY);
  try {
    if (!target) throw new Error('Unavailable storage.');
    target.setItem(HISTORY_KEY, JSON.stringify(items));
    return { items, warning: null };
  } catch {
    return { items, warning: 'Hasil selesai, tetapi tidak dapat disimpan di browser. Salin hasil sebelum menutup halaman.' };
  }
}

export function clearHistory(storage) {
  try {
    const target = storageOrNull(storage);
    if (!target) throw new Error('Unavailable storage.');
    target.removeItem(HISTORY_KEY);
    return { items: [], warning: null };
  } catch {
    return { ...loadHistory(storage), warning: 'Riwayat tidak dapat dihapus. Periksa izin penyimpanan browser.' };
  }
}

export function formatResultText(result) {
  const byteBasis = result.details?.download?.byteBasis;
  const applicationThroughput = byteBasis === 'decoded-body';
  const lines = [
    'Lumin Speedtest',
    `Waktu: ${formatDate(result.timestamp)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
    `Download${applicationThroughput ? ' (throughput aplikasi)' : ''}: ${formatNumber(result.download)} Mbps`,
    ...(byteBasis === 'encoded-body'
      ? ['Basis download: byte body HTTP sebelum dekompresi; tidak mencakup header atau overhead transport.']
      : applicationThroughput
        ? ['Basis download: byte payload setelah dekompresi. Ukuran body terkompresi tidak tersedia untuk sebagian request; seluruh fase memakai basis payload.'] : []),
    `Upload: ${formatNumber(result.upload)} Mbps`,
    `Ping HTTP (median): ${formatNumber(result.ping)} ms`,
    `Jitter HTTP (rata-rata |ΔRTT|): ${formatNumber(result.jitter)} ms`,
    `Server: ${result.server?.name || 'Tidak tersedia'}${result.server?.region ? ` / ${result.server.region}` : ''}`,
    'Metode: transfer HTTP berurutan; waktu request sampai seluruh respons diterima.',
    'Hasil menggambarkan jalur ke endpoint ini, bukan kapasitas absolut koneksi.',
  ];
  if (result.notes?.length) lines.push(`Catatan: ${result.notes.join(' ')}`);
  return lines.join('\n');
}

export async function copyResult(result) {
  const text = formatResultText(result);
  if (navigator.clipboard?.writeText && globalThis.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* Try a user-gesture fallback. */ }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.className = 'copy-helper';
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-label', 'Hasil pengujian untuk disalin');
  document.body.append(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } finally { textarea.remove(); }
  if (!copied) throw new Error('Browser menolak clipboard. Izinkan akses clipboard atau gunakan HTTPS.');
}
