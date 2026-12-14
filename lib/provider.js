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
  token = typeof token === 'string' ? token.trim() : '';
  const url = token ? `https://api.ipinfo.io/lite/${encodeURIComponent(ip)}`
    : `https://ipwho.is/${encodeURIComponent(ip)}?fields=ip,success,connection,country,country_code`;
  const headers = token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' };
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return unavailable('unavailable');
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers,
      signal: controller.signal, redirect: 'error', cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return unavailable('unavailable');
    }
    const data = await response.json();
    if (!data || typeof data.ip !== 'string' || !isIP(data.ip) || canonical(data.ip) !== canonical(ip) || data.bogon === true || (!token && data.success !== true)) return unavailable('unavailable');
    const clean = (value, max) => typeof value === 'string' && (!token || !value.includes(token))
      ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) || null : null;
    const isp = token ? clean(data.as_name, 160) : clean(data.connection?.org, 160) || clean(data.connection?.isp, 160);
    const rawAsn = token ? data.asn : (Number.isSafeInteger(data.connection?.asn) && data.connection.asn > 0 && data.connection.asn <= 4294967295 ? `AS${data.connection.asn}` : null);
    const asn = typeof rawAsn === 'string' && /^AS[0-9]{1,10}$/.test(rawAsn) && (!token || !rawAsn.includes(token)) ? rawAsn : null;
    const country = clean(data.country, 80);
    const countryCode = typeof data.country_code === 'string' && /^[A-Z]{2}$/.test(data.country_code) && (!token || !data.country_code.includes(token)) ? data.country_code : null;
    return { isp, asn, country, countryCode, lookupStatus: isp ? 'ok' : 'unavailable' };
  } catch {
    return unavailable('unavailable');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
