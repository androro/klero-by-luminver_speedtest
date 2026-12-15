// Only use geolocation supplied by Vercel for a validated public client IP.
export function ipLocation(headers, ip, isVercel) {
  if (!isVercel || !ip) return null;
  const clean = (value) => {
    if (typeof value !== 'string' || value.length > 400) return null;
    try { return decodeURIComponent(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0,100) || null; } catch { return null; }
  };
  const code = headers['x-vercel-ip-country'];
  const countryCode = typeof code === 'string' && /^[A-Z]{2}$/.test(code) ? code : null;
  const rawRegion = headers['x-vercel-ip-country-region'];
  const region = typeof rawRegion === 'string' && /^[A-Z0-9]{1,3}$/.test(rawRegion) ? rawRegion : null;
  const city = clean(headers['x-vercel-ip-city']);
  return city || region || countryCode ? { city, region, countryCode, source: 'vercel-ip' } : null;
}
