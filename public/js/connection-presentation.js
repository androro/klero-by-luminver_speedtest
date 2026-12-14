// A missing optional lookup must not hide the independently available public IP.
export function connectionPresentation({ client = {}, server = {} } = {}) {
  const provider = client.isp || client.asn || '';
  const hasProvider = Boolean(client.ip && provider && client.lookupStatus === 'ok');
  const providerMeta = hasProvider ? [client.isp ? client.asn : null, client.country].filter(Boolean).join(' · ') : '';
  return {
    hasProvider,
    provider: hasProvider ? provider : '',
    providerMeta,
    ip: client.ip || 'Tidak terdeteksi',
    server: server.platform === 'local' ? 'Server lokal · development' : server.platform === 'vercel'
      ? `${server.name}${server.region ? ` · ${server.region}` : ''}` : 'Tidak terdeteksi',
  };
}
