import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ping from '../api/ping.js';
import upload from '../api/upload.js';
import info from '../api/info.js';
import { sendJson, setMeasurementHeaders, setSecurityHeaders } from '../lib/server.js';
import { generatePayloads } from './generate-payloads.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = resolve(projectRoot, 'public');
const apiRoutes = new Map([['/api/ping', ping], ['/api/upload', upload], ['/api/info', info]]);
const mimeTypes = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.bin': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
});

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJson(res, 405, { status: 'error', error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { sendJson(res, 400, { status: 'error', error: 'INVALID_PATH' }); return; }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').some((part) => part.startsWith('.'))) {
    sendJson(res, 404, { status: 'error', error: 'NOT_FOUND' });
    return;
  }
  const candidate = resolve(publicRoot, `.${decoded === '/' ? '/index.html' : decoded}`);
  if (!candidate.startsWith(`${publicRoot}${sep}`)) {
    sendJson(res, 404, { status: 'error', error: 'NOT_FOUND' }); return;
  }
  try {
    const filename = await realpath(candidate);
    if (!filename.startsWith(`${publicRoot}${sep}`)) throw new Error('Outside public directory.');
    const details = await stat(filename);
    if (!details.isFile()) throw new Error('Not a file.');
    setSecurityHeaders(res);
    if (decoded.startsWith('/assets/payloads/') || decoded.startsWith('/assets/video/')) setMeasurementHeaders(res);
    else res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', mimeTypes[extname(filename)] || 'application/octet-stream');
    let range;
    if (extname(filename) === '.mp4') {
      res.setHeader('Accept-Ranges', 'bytes');
      if (req.headers.range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        const start = match?.[1] ? Number(match[1]) : Math.max(0, details.size - Number(match?.[2]));
        const end = match?.[1] && match[2] ? Math.min(details.size - 1, Number(match[2])) : details.size - 1;
        if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= details.size) {
          res.setHeader('Content-Range', `bytes */${details.size}`); res.statusCode = 416; res.end(); return;
        }
        range = { start, end };
        res.setHeader('Content-Range', `bytes ${start}-${end}/${details.size}`);
      }
    }
    res.setHeader('Content-Length', range ? range.end - range.start + 1 : details.size);
    res.statusCode = range ? 206 : 200;
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = createReadStream(filename, range);
    const cleanup = () => stream.destroy();
    res.once('close', cleanup);
    stream.once('error', () => {
      if (!res.headersSent) sendJson(res, 500, { status: 'error', error: 'FILE_READ_FAILED' });
      else res.destroy();
    });
    stream.once('close', () => res.removeListener('close', cleanup));
    stream.pipe(res);
  } catch {
    sendJson(res, 404, { status: 'error', error: 'NOT_FOUND' });
  }
}

export function createDevServer() {
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const handler = apiRoutes.get(pathname);
      if (handler) { await handler(req, res); return; }
      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { status: 'error', error: 'NOT_FOUND' }); return;
      }
      await serveStatic(req, res, pathname);
    } catch {
      if (!res.headersSent) sendJson(res, 500, { status: 'error', error: 'INTERNAL_ERROR' });
      else res.destroy();
    }
  });
  server.requestTimeout = 25_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await generatePayloads();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  const server = createDevServer();
  server.listen(port, host, () => console.log(`KLERO: http://${host}:${port}`));
  const shutdown = () => {
    server.close();
    server.closeAllConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
