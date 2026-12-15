const labels = { wifi: 'Wi-Fi', ethernet: 'LAN (Ethernet)', cellular: 'Seluler', unknown: 'Tidak terdeteksi' };
const known = value => ['wifi', 'ethernet', 'cellular'].includes(value);
export function detectNetwork(selection = 'auto', nav = globalThis.navigator) {
  if (known(selection)) return { type: selection, source: 'manual' };
  const type = nav?.connection?.type ?? nav?.mozConnection?.type ?? nav?.webkitConnection?.type;
  return known(type) ? { type, source: 'browser' } : { type: 'unknown', source: 'unknown' };
}
export function sanitizeNetwork(value) {
  return known(value?.type) && ['manual', 'browser'].includes(value?.source)
    ? { type: value.type, source: value.source } : { type: 'unknown', source: 'unknown' };
}
export function networkLabel(value) {
  const { type, source } = sanitizeNetwork(value);
  return `${labels[type]}${source === 'manual' ? ' · manual' : source === 'browser' ? ' · otomatis' : ''}`;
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
  return [name, asn].filter(Boolean).join(' · ') || 'Tidak terdeteksi';
}
