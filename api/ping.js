import { guardRequest, sendJson } from '../lib/server.js';

export default function handler(req, res) {
  if (!guardRequest(req, res, 'GET', 'ping')) return;
  sendJson(res, 200, { status: 'ok', timestamp: Date.now() });
}
