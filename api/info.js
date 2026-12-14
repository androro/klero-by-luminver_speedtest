import { guardRequest, publicClientIp, sendJson, UPLOAD_MAX_BYTES } from '../lib/server.js';

export default function handler(req, res) {
  if (!guardRequest(req, res, 'GET', 'info')) return;
  const isVercel = process.env.VERCEL === '1';
  const region = isVercel && /^[a-z]{3}\d+$/.test(process.env.VERCEL_REGION || '')
    ? process.env.VERCEL_REGION : null;
  sendJson(res, 200, {
    status: 'ok',
    timestamp: Date.now(),
    server: {
      name: isVercel ? 'Vercel Functions' : 'Local development server',
      region,
      platform: isVercel ? 'vercel' : 'local',
    },
    client: { ip: publicClientIp(req), isp: null },
    limits: { uploadMaxBytes: UPLOAD_MAX_BYTES },
    method: 'HTTP application-layer measurement',
  });
}
