// Keep all connection cards visible, including when lookup fails.
export function connectionPresentation({ client = {}, server = {} } = {}) {
  const provider = client.isp || client.asn || '';
  const detected = Boolean(client.ip && provider && client.lookupStatus === 'ok');
  const providerMeta = detected ? [client.isp ? client.asn : null, client.country].filter(Boolean).join(' · ') : '';
  return {
    hasProvider: true,
    provider: detected ? provider : 'Tidak terdeteksi',
    providerMeta,
    ip: client.ip || 'Tidak terdeteksi',
    server: server.platform === 'local' ? 'Server lokal · development' : server.platform === 'vercel'
      ? `${server.name}${server.region ? ` · ${server.region}` : ''}` : 'Tidak terdeteksi',
  };
}
