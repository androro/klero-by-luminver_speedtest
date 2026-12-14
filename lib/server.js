import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

export const UPLOAD_MAX_BYTES = 4_000_000;
export const UPLOAD_TIMEOUT_MS = 20_000;
export const MEASUREMENT_CACHE_CONTROL = 'no-store, no-cache, max-age=0, must-revalidate, no-transform';
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
});

export function setSecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
}

export function setMeasurementHeaders(res) {
  setSecurityHeaders(res);
  res.setHeader('Cache-Control', MEASUREMENT_CACHE_CONTROL);
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

export function sendJson(res, statusCode, value) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(value);
  setMeasurementHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

export function rejectRequest(req, res, statusCode, error, message) {
  // Stop consuming a rejected upload. Let Node flush the error response before
  // closing the connection; destroying the request first can hide the HTTP error.
  if (!req.complete && !req.destroyed) {
    req.pause();
    res.shouldKeepAlive = false;
    res.setHeader('Connection', 'close');
  }
  sendJson(res, statusCode, { status: 'error', error, message });
}

function header(req, name) {
  const value = req.headers[name];
  return typeof value === 'string' ? value : '';
}

export function isSameOriginRequest(req) {
  const site = header(req, 'sec-fetch-site');
  if (site === 'cross-site' || site === 'same-site') return false;
  const origin = header(req, 'origin');
  if (!origin) return true; // Command-line clients may omit Origin; this is not authentication.
  try {
    const parsed = new URL(origin);
    const host = header(req, 'host').toLowerCase();
    const forwardedProtocol = header(req, 'x-forwarded-proto').split(',')[0].trim();
    const protocol = process.env.VERCEL === '1'
      ? (forwardedProtocol === 'http' ? 'http:' : 'https:')
      : (req.socket?.encrypted ? 'https:' : 'http:');
    return parsed.origin === `${protocol}//${host}`;
  } catch {
    return false;
  }
}

function trustedAddress(req) {
  // Vercel overwrites this header at its edge. Never trust arbitrary forwarded
  // headers on the native local server, and never turn them into an ISP guess.
  const candidate = process.env.VERCEL === '1'
    ? header(req, 'x-vercel-forwarded-for').split(',')[0].trim()
    : (req.socket?.remoteAddress || '');
  return isIP(candidate) ? candidate : null;
}

export function isPublicAddress(address) {
  const version = isIP(address || '');
  if (version === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99)))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
      || (a === 203 && b === 0 && c === 113));
  }
  if (version === 6) {
    // URL canonicalization also removes leading zeroes, so alternate spellings
    // such as 2001:0db8::1 cannot pass the documentation-range exclusion.
    const lower = new URL(`http://[${address}]/`).hostname.slice(1, -1).toLowerCase();
    // Only globally routable unicast (2000::/3). Local, multicast, loopback,
    // mapped IPv4 and documentation ranges are deliberately not displayed.
    return /^[23]/.test(lower) && !lower.startsWith('2001:db8:')
      && !lower.startsWith('3fff:') && !lower.startsWith('2001:0:');
  }
  return false;
}

export function publicClientIp(req) {
  if (process.env.VERCEL !== '1') return null;
  const address = trustedAddress(req);
  return isPublicAddress(address) ? address : null;
}

export function createRateLimiter({ windowMs = 60_000, maxEntries = 10_000 } = {}) {
  const entries = new Map();
  let nextSweep = 0;
  const sweep = (now) => {
    for (const [key, value] of entries) if (value.resetAt <= now) entries.delete(key);
    nextSweep = now + Math.min(windowMs, 30_000);
  };
  return {
    get size() { return entries.size; },
    check(bucket, key, limit, now = Date.now()) {
      if (now >= nextSweep || entries.size >= maxEntries) sweep(now);
      const id = `${bucket}:${key}`;
      let entry = entries.get(id);
      if (!entry || entry.resetAt <= now) {
        if (entries.size >= maxEntries) return { allowed: false, retryAfter: Math.ceil(windowMs / 1000) };
        entry = { count: 0, resetAt: now + windowMs };
        entries.set(id, entry);
      }
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      if (entry.count >= limit) return { allowed: false, retryAfter };
      entry.count += 1;
      return { allowed: true, retryAfter: 0 };
    },
  };
}

// A small process-local guard only. Serverless instances do not share this map;
// use Vercel Firewall rate limits for deployment-wide protection (see README).
const limiter = createRateLimiter();
const REQUEST_LIMITS = Object.freeze({ ping: 80, info: 30, upload: 180 });

export function guardRequest(req, res, method, bucket) {
  setMeasurementHeaders(res);
  if (req.method !== method) {
    res.setHeader('Allow', method);
    rejectRequest(req, res, 405, 'METHOD_NOT_ALLOWED', `Use ${method}.`);
    return false;
  }
  if (!isSameOriginRequest(req)) {
    rejectRequest(req, res, 403, 'CROSS_ORIGIN_DENIED', 'Requests must originate from this site.');
    return false;
  }
  const key = createHash('sha256').update(trustedAddress(req) || 'unknown').digest('hex');
  const result = limiter.check(bucket, key, REQUEST_LIMITS[bucket]);
  if (!result.allowed) {
    res.setHeader('Retry-After', result.retryAfter);
    rejectRequest(req, res, 429, 'RATE_LIMITED', 'Too many requests. Please wait before testing again.');
    return false;
  }
  return true;
}

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function validateUploadHeaders(req) {
  if (header(req, 'content-type').split(';')[0].trim().toLowerCase() !== 'application/octet-stream') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/octet-stream.');
  }
  const encoding = header(req, 'content-encoding').trim().toLowerCase();
  if (encoding && encoding !== 'identity') {
    throw new HttpError(415, 'UNSUPPORTED_ENCODING', 'Compressed upload bodies are not supported.');
  }
  const lengthHeader = req.headers['content-length'];
  if (lengthHeader === undefined) return null; // Chunked requests are counted as they arrive.
  if (typeof lengthHeader !== 'string' || !/^\d+$/.test(lengthHeader)) {
    throw new HttpError(400, 'INVALID_CONTENT_LENGTH', 'Content-Length must be a non-negative integer.');
  }
  const length = Number(lengthHeader);
  if (!Number.isSafeInteger(length)) throw new HttpError(400, 'INVALID_CONTENT_LENGTH', 'Invalid Content-Length.');
  if (length > UPLOAD_MAX_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Upload limit is ${UPLOAD_MAX_BYTES} bytes per request.`);
  }
  if (length === 0) throw new HttpError(400, 'EMPTY_BODY', 'An upload payload is required.');
  return length;
}

export function countUploadBytes(req, { maxBytes = UPLOAD_MAX_BYTES, timeoutMs = UPLOAD_TIMEOUT_MS, expectedBytes = null, response = null } = {}) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let settled = false;
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
      req.removeListener('close', onClose);
      response?.removeListener('close', onResponseClose);
      req.signal?.removeEventListener('abort', onAborted);
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) { req.pause(); reject(error); }
      else resolve(bytes);
    };
    const onData = (chunk) => {
      bytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
      if (bytes > maxBytes) finish(new HttpError(413, 'PAYLOAD_TOO_LARGE', `Upload limit is ${maxBytes} bytes per request.`));
    };
    const onEnd = () => {
      if (bytes === 0) return finish(new HttpError(400, 'EMPTY_BODY', 'An upload payload is required.'));
      if (expectedBytes !== null && expectedBytes !== bytes) {
        return finish(new HttpError(400, 'INCOMPLETE_BODY', 'The received byte count did not match Content-Length.'));
      }
      finish();
    };
    const onError = () => finish(new HttpError(400, 'TRANSFER_ERROR', 'The upload could not be read.'));
    const onAborted = () => finish(new HttpError(499, 'CLIENT_ABORTED', 'The client disconnected.'));
    const onClose = () => { if (!req.complete) onAborted(); };
    const onResponseClose = () => { if (!response.writableEnded) onAborted(); };

    if (req.aborted || req.destroyed || req.signal?.aborted) return onAborted();
    // If an upstream integration has already consumed the body, fail loudly
    // instead of hanging or reporting zero bytes. Raw Vercel helpers are disabled
    // by NODEJS_HELPERS=0 in vercel.json; no request.body getter is ever touched.
    if (req.readableEnded) return finish(new HttpError(400, 'BODY_ALREADY_CONSUMED', 'The request body is not available as a stream.'));
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('error', onError);
    req.once('aborted', onAborted);
    req.once('close', onClose);
    response?.once('close', onResponseClose);
    req.signal?.addEventListener('abort', onAborted, { once: true });
    timer = setTimeout(() => finish(new HttpError(408, 'UPLOAD_TIMEOUT', 'The upload exceeded the request time limit.')), timeoutMs);
    timer.unref?.();
  });
}
