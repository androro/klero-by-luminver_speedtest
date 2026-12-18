import { t, locale } from './i18n.js';
// Store only approximate locality labels, never the IP or coordinates.
function locality(value, max = 100) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  if (!text || !/\p{L}/u.test(text) || text.includes(':') || /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text)) return null;
  return text;
}
export function sanitizeLocation(value) {
  if (!['vercel-ip', 'provider-country'].includes(value?.source)) return null;
  const city = value.source === 'vercel-ip' ? locality(value.city) : null;
  const region = value.source === 'vercel-ip' && /^[A-Z0-9]{1,3}$/.test(value.region || '') ? value.region : null;
  const countryCode = value.source === 'vercel-ip' && /^[A-Z]{2}$/.test(value.countryCode || '') ? value.countryCode : null;
  const country = locality(value.country, 80);
  return city || region || countryCode || country ? { city, region, countryCode, country, source: value.source } : null;
}
export function locationSnapshot(client) {
  if (!client?.ip) return null;
  return sanitizeLocation({ ...client.location, country: client.country, source: 'vercel-ip' === client.location?.source ? 'vercel-ip' : 'provider-country' });
}
export function locationLabel(value, fallback = t('Tidak tercatat')) {
  const location = sanitizeLocation(value);
  if (!location) return fallback;
  let country = location.country;
  if (location.countryCode) {
    try { country = new Intl.DisplayNames([locale], { type: 'region' }).of(location.countryCode) || country; }
    catch { country ||= location.countryCode; }
  }
  return [location.city || location.region, country].filter(Boolean).join(', ') || fallback;
}
