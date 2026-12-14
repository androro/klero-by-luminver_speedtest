import { isPublicAddress } from './server.js';
import { isIP } from 'node:net';

const unavailable = lookupStatus => ({ isp: null, asn: null, country: null, countryCode: null, lookupStatus });
const canonical = ip => isIP(ip) === 6 ? new URL(`http://[${ip}]/`).hostname : ip;

// Only the validated public IP supplied by our trusted server is queried.
// No IP or lookup result is cached or logged. No upstream error is exposed.
export async function lookupProvider(ip, {
  token = process.env.IPINFO_TOKEN, fetchImpl = globalThis.fetch,
  timeoutMs = 3000, signal,
} = {}) {
  if (!isPublicAddress(ip)) return unavailable('no-public-ip');
  if (typeof token !== 'string' || !token.trim()) return unavailable('not-configured');
  token = token.trim();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return unavailable('unavailable');
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetchImpl(`https://api.ipinfo.io/lite/${encodeURIComponent(ip)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: controller.signal, redirect: 'error', cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return unavailable('unavailable');
    }
    const data = await response.json();
    if (!data || typeof data.ip !== 'string' || !isIP(data.ip) || canonical(data.ip) !== canonical(ip) || data.bogon === true) return unavailable('unavailable');
    const clean = (value, max) => typeof value === 'string' && !value.includes(token)
      ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) || null : null;
    const isp = clean(data.as_name, 160);
    const asn = typeof data.asn === 'string' && /^AS[0-9]{1,10}$/.test(data.asn) && !String(data.asn).includes(token) ? data.asn : null;
    const country = clean(data.country, 80);
    const countryCode = typeof data.country_code === 'string' && /^[A-Z]{2}$/.test(data.country_code) && !String(data.country_code).includes(token) ? data.country_code : null;
    return { isp, asn, country, countryCode, lookupStatus: isp ? 'ok' : 'unavailable' };
  } catch {
    return unavailable('unavailable');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
