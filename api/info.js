import { guardRequest, publicClientIp, sendJson, UPLOAD_MAX_BYTES } from '../lib/server.js';

import { ipLocation } from '../lib/ip-location.js';
import { lookupProvider } from '../lib/provider.js';

export default async function handler(req, res) {
  if (!guardRequest(req, res, 'GET', 'info')) return;
  const isVercel = process.env.VERCEL === '1';
  const region = isVercel && /^[a-z]{3}\d+$/.test(process.env.VERCEL_REGION || '')
    ? process.env.VERCEL_REGION : null;
  const ip = publicClientIp(req);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (req.signal?.aborted || res.destroyed) return;
  req.signal?.addEventListener('abort', abort, { once: true });
  res.once('close', abort);
  let provider;
  try {
    provider = await lookupProvider(ip, { signal: controller.signal });
  } finally {
    req.signal?.removeEventListener('abort', abort);
    res.removeListener('close', abort);
  }
  if (controller.signal.aborted) return;
  sendJson(res, 200, {
    status: 'ok',
    timestamp: Date.now(),
    server: {
      name: isVercel ? 'Vercel Functions' : 'Local development server',
      region,
      platform: isVercel ? 'vercel' : 'local',
    },
    client: { ip, ...provider, location: ipLocation(req.headers, ip, isVercel) },
    limits: { uploadMaxBytes: UPLOAD_MAX_BYTES },
    method: 'HTTP application-layer measurement',
  });
}
