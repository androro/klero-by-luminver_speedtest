import { t } from './i18n.js';
const labels = { wifi: 'Wi-Fi', ethernet: 'LAN (Ethernet)', cellular: t('Seluler'), unknown: t('Belum dipilih') };
const categories = { mobile: t('Operator seluler'), broadband: 'Broadband', mixed: t('Seluler / broadband') };
const known = value => ['wifi', 'ethernet', 'cellular'].includes(value);
const validCategory = value => typeof value === 'string' && Object.hasOwn(categories, value);
export const NETWORK_PREFERENCE_KEY = 'klero:network-preference:v1';

export function normalizeNetworkPreference(value) {
  return known(value) ? value : 'auto';
}
export function loadNetworkPreference(storage) {
  try { return normalizeNetworkPreference((storage ?? globalThis.localStorage)?.getItem(NETWORK_PREFERENCE_KEY)); }
  catch { return 'auto'; }
}
export function saveNetworkPreference(value, storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    if (!target) return false;
    target.setItem(NETWORK_PREFERENCE_KEY, normalizeNetworkPreference(value));
    return true;
  } catch { return false; }
}

// IP-to-ASN lookup supplies an organization name, not the local interface type.
// Conservative name rules identify a provider category only. Unlisted names/ASNs stay unknown.
export function estimateProviderCategory(client) {
  const { name } = providerSnapshot(client);
  if (!name) return null;
  const normalized = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b(vpn|proxy|warp|cloudflare|hosting|datacenter|data center|cloud|tunnel)\b/.test(normalized)) return null;
  const mobile = /\b(mobile|cellular|seluler|telekomunikasi selular|telekomunikasi seluler|smartfren)\b/.test(normalized);
  const broadband = /\b(fixed broadband|fiber|fibre|ftth|indihome|biznet|myrepublic|first media|iconnet)\b/.test(normalized);
  // These organizations can serve both fixed and mobile customers. Never infer the access medium.
  if (/\b(telkomsel|telekomunikasi selular|telekomunikasi seluler|indosat|xlsmart|xl axiata|smartfren)\b/.test(normalized) || (mobile && broadband)) return 'mixed';
  if (broadband) return 'broadband';
  if (mobile) return 'mobile';
  return null;
}
export function detectNetwork(selection = 'auto', nav = globalThis.navigator, client = null) {
  if (known(selection)) return { type: selection, source: 'manual' };
  const type = [nav?.connection?.type, nav?.mozConnection?.type, nav?.webkitConnection?.type].find(known);
  if (type) return { type, source: 'browser' };
  return resolveNetworkAtStart(null, client);
}
export function resolveNetworkAtStart(network, client) {
  const direct = sanitizeNetwork(network);
  if (direct.source === 'manual' || direct.source === 'browser') return direct;
  const category = estimateProviderCategory(client);
  return category ? { type: 'unknown', source: 'provider', category } : { type: 'unknown', source: 'unknown' };
}
export function sanitizeNetwork(value) {
  if (known(value?.type) && ['manual', 'browser'].includes(value?.source)) return { type: value.type, source: value.source };
  if (value?.type === 'unknown' && value?.source === 'provider' && validCategory(value.category)) return { type: 'unknown', source: 'provider', category: value.category };
  return { type: 'unknown', source: 'unknown' };
}
export function networkPresentation(value) {
  const { type, source, category } = sanitizeNetwork(value);
  return {
    label: source === 'provider' ? categories[category] : labels[type],
    hint: source === 'manual' ? t('Pilihan manual') : source === 'browser' ? t('Terdeteksi otomatis') : source === 'provider' ? t('Perkiraan dari provider') : t('Pilih jenis koneksi'),
  };
}
export function networkLabel(value) {
  const { type, source, category } = sanitizeNetwork(value);
  if (source === 'provider') return `${categories[category]} · ${t('estimasi provider')}`;
  return `${labels[type]}${source === 'manual' ? ' · manual' : source === 'browser' ? t(' · otomatis') : ''}`;
}
export function providerSnapshot(client) {
  if (client?.lookupStatus !== 'ok') return { name: null, asn: null };
  return sanitizeProvider({ name: client.isp, asn: client.asn });
}
export function sanitizeProvider(value) {
  // Only explicitly named organization and ASN fields; never copy IP or the client object.
  return {
    name: typeof value?.name === 'string' ? value.name.trim().slice(0, 160) || null : null,
    asn: typeof value?.asn === 'string' && /^AS[0-9]{1,10}$/.test(value.asn) ? value.asn : null,
  };
}
export function providerLabel(value) {
  const { name, asn } = sanitizeProvider(value);
  return [name, asn].filter(Boolean).join(' · ') || t('Tidak terdeteksi');
}
