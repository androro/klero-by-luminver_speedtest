import { t } from './i18n.js';
import { LEVELS, qualifies, summarizeVideo } from './video-test.js';
import { sanitizeLocation, locationLabel } from './location-context.js';
import { sanitizeNetwork, sanitizeProvider, networkLabel, providerLabel } from './network-context.js';
import { formatDate, formatNumber } from './utils.js';
import { copyText } from './results.js';
export const VIDEO_HISTORY_KEY = 'klero:video-history:v1';
export const MAX_VIDEO_HISTORY = 20;
const MAX_CHARS = 200_000;
const storageOrNull = storage => { try { return storage ?? globalThis.localStorage ?? null; } catch { return null; } };
const nonnegative = value => Number.isFinite(value) && value >= 0;
const reasons = new Set(['completed','timeout','network-error','unsupported-media','decode-error','playback-blocked','media-aborted','media-error','playback-error']);
export function validateVideoResult(value) {
  if (!value || typeof value.id !== 'string' || !value.id || value.id.length > 120 || typeof value.timestamp !== 'string' || !Number.isFinite(Date.parse(value.timestamp)) || !Array.isArray(value.results) || !value.results.length || value.results.length > LEVELS.length) return null;
  const results = [];
  for (const [index, sample] of value.results.entries()) {
    if (!sample || sample.resolution !== LEVELS[index] || !Number.isInteger(sample.height) || sample.height < 0 || sample.height > 8192 || !(sample.startupMs === null || nonnegative(sample.startupMs)) || !nonnegative(sample.bufferMs) || !Number.isSafeInteger(sample.bufferCount) || sample.bufferCount < 0 || typeof sample.completed !== 'boolean' || !reasons.has(sample.reason) || sample.completed !== (sample.reason === 'completed') || (sample.completed && sample.startupMs === null) || (index && !qualifies(results[index-1]))) return null;
    results.push({ resolution: sample.resolution, height: sample.height, startupMs: sample.startupMs, bufferMs: sample.bufferMs, bufferCount: sample.bufferCount, completed: sample.completed, reason: sample.reason });
  }
  // A run with no qualifying resolution can still have measured playback. Do not
  // persist cancelled sessions or attempts that never started playing a clip.
  if (!results.some(sample => sample.startupMs !== null) || (results.length < LEVELS.length && qualifies(results.at(-1)))) return null;
  return { id: value.id, timestamp: new Date(value.timestamp).toISOString(), ...summarizeVideo(results), location: sanitizeLocation(value.location), provider: sanitizeProvider(value.provider), network: sanitizeNetwork(value.network) };
}
export function loadVideoHistory(storage) {
  const target = storageOrNull(storage);
  if (!target) return { items: [], warning: t('Penyimpanan riwayat video tidak tersedia.') };
  try {
    const raw = target.getItem(VIDEO_HISTORY_KEY);
    if (!raw) return { items: [], warning: null };
    if (raw.length > MAX_CHARS) throw Error('Too large');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw Error('Invalid history');
    const items = parsed.map(validateVideoResult).filter(Boolean).sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, MAX_VIDEO_HISTORY);
    return { items, warning: items.length < Math.min(parsed.length, MAX_VIDEO_HISTORY) ? t('Sebagian riwayat video tidak valid.') : null };
  } catch { return { items: [], warning: t('Riwayat video tidak dapat dibaca.') }; }
}
export function saveVideoResult(value, storage) {
  const clean = validateVideoResult(value), target = storageOrNull(storage);
  if (!clean) return { items: loadVideoHistory(target).items, warning: t('Tes video belum memiliki hasil pemutaran yang dapat disimpan.') };
  const items = [clean, ...loadVideoHistory(target).items.filter(item => item.id !== clean.id)].sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, MAX_VIDEO_HISTORY);
  try { if (!target) throw Error('Unavailable'); target.setItem(VIDEO_HISTORY_KEY, JSON.stringify(items)); return { items, warning: null }; }
  catch { return { items, warning: t('Hasil video tidak dapat disimpan. Salin hasil sebelum menutup halaman.') }; }
}
export function clearVideoHistory(storage) {
  const target = storageOrNull(storage);
  try { if (!target) throw Error('Unavailable'); target.removeItem(VIDEO_HISTORY_KEY); return { items: [], warning: null }; }
  catch { return { ...loadVideoHistory(target), warning: t('Riwayat video tidak dapat dihapus.') }; }
}
export const videoResolutionLabel = result => result.resolution ? `${result.resolution}p${result.resolution === 2160 ? ' (4K)' : ''}` : t('Belum memenuhi');
export const videoSeconds = ms => Number.isFinite(ms) ? `${formatNumber(ms / 1000)} ${t('dtk')}` : '—';
export const videoBufferLabel = sample => Number.isFinite(sample?.startupMs) ? `${sample.bufferCount} ${t('kali')} · ${videoSeconds(sample.bufferMs)}` : '—';
export function formatVideoResultText(value) {
  const result = validateVideoResult(value);
  if (!result) throw Error(t('Hasil video tidak lengkap.'));
  return ['KLERO by LuminVer · Video Test', `${t('Waktu:')} ${formatDate(result.timestamp)}`, `${t('Resolusi maksimal:')} ${videoResolutionLabel(result)}`, `${t('Waktu muat:')} ${videoSeconds(result.sample?.startupMs)}`, `Buffering: ${videoBufferLabel(result.sample)}`, `${t('Resolusi yang diukur:')} ${result.sample?.resolution}p`, `${t('Lokasi perkiraan:')} ${locationLabel(result.location)}`, `Provider: ${providerLabel(result.provider)}`, `${t('Jenis koneksi:')} ${networkLabel(result.network)}`].join('\n');
}
export const copyVideoResult = result => copyText(formatVideoResultText(result));
