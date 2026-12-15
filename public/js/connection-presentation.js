// Keep all connection cards visible, including when lookup fails.
export function connectionPresentation({ client = {}, server = {} } = {}) {
  const provider = client.isp || client.asn || '';
  const detected = Boolean(client.ip && provider && client.lookupStatus === 'ok');
  const providerMeta = detected ? [client.isp ? client.asn : null, client.country].filter(Boolean).join(' · ') : '';
  const location = client.location;
  const code = location?.countryCode;
  let countryName = null;
  if (/^[A-Z]{2}$/.test(code || '')) { try { countryName = new Intl.DisplayNames(['id'], { type: 'region' }).of(code); } catch { countryName = code; } }
  return {
    hasProvider: true,
    provider: detected ? provider : 'Tidak terdeteksi',
    providerMeta,
    location: client.ip ? [location?.city || location?.region, countryName || client.country].filter(Boolean).join(', ') || 'Tidak tersedia' : 'Tidak tersedia',
    ip: client.ip || 'Tidak terdeteksi',
    server: server.platform === 'local' ? 'Server lokal · development' : server.platform === 'vercel'
      ? `${server.name}${server.region ? ` · ${server.region}` : ''}` : 'Tidak terdeteksi',
  };
}
