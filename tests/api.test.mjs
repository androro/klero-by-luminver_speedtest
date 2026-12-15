import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { PassThrough } from 'node:stream';
import { createDevServer } from '../scripts/dev.mjs';
import { countUploadBytes, createRateLimiter, isPublicAddress, validateUploadHeaders } from '../lib/server.js';

// These integration tests send real HTTP requests to the same handlers used by
// the application. Loopback transfer rates are never treated as internet speed.
let server;
let base;

before(async () => {
  server = await createDevServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

function request(path, { method = 'POST', headers = {}, chunks = [] } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${path}`, {
      method,
      headers: { Connection: 'close', ...headers },
    }, (res) => {
      const body = [];
      res.on('data', (chunk) => body.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(body).toString('utf8'),
      }));
      res.on('error', reject);
    });
    req.setTimeout(5_000, () => req.destroy(new Error('Test request timed out')));
    req.on('error', reject);
    for (const chunk of chunks) req.write(chunk);
    req.end();
  });
}

test('ping is a small, uncached HTTP 200 response with a fresh timestamp', async () => {
  const start = Date.now();
  const response = await fetch(`${base}/api/ping?test=${start}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('content-type'), /application\/json/);
  const body = await response.text();
  assert.ok(Buffer.byteLength(body) < 256);
  const result = JSON.parse(body);
  assert.equal(result.status, 'ok');
  assert.ok(result.timestamp >= start && result.timestamp <= Date.now());
});

test('info exposes only honest local information and the application upload limit', async () => {
  const response = await fetch(`${base}/api/info`, {
    headers: {
      'x-forwarded-for': '8.8.8.8',
      'x-vercel-forwarded-for': '1.1.1.1',
    },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const result = await response.json();
  assert.equal(result.status, 'ok');
  assert.equal(result.server.platform, 'local');
  assert.equal(result.client.ip, null, 'untrusted forwarded IPs must not become public-IP claims');
  assert.equal(result.client.isp, null);
  assert.equal(result.limits.uploadMaxBytes, 4_000_000);
  assert.equal(result.env, undefined);
});

test('all three static download payloads have their actual decimal MB sizes', async () => {
  for (const size of [1, 5, 10]) {
    const response = await fetch(`${base}/assets/payloads/${size}mb.bin?sample=${Date.now()}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.match(response.headers.get('cache-control'), /no-transform/);
    assert.match(response.headers.get('content-type'), /application\/octet-stream/);
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(Number(response.headers.get('content-length')), size * 1_000_000);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, size * 1_000_000);
    const sample = bytes.subarray(0, 65_536);
    assert.ok(deflateRawSync(sample).length >= sample.length * 0.99,
      'payload should be incompressible random bytes, not a zero-filled shortcut');
  }
});

test('upload acknowledges actual binary bytes including the inclusive 4 MB limit', async () => {
  for (const length of [1, 65_537, 1_000_000, 4_000_000]) {
    const response = await fetch(`${base}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', Origin: base },
      body: randomBytes(length),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const result = await response.json();
    assert.equal(result.status, 'ok');
    assert.equal(result.receivedBytes, length);
    assert.ok(Number.isFinite(result.readDurationMs) && result.readDurationMs >= 0,
      'handler read time is a diagnostic, never the client throughput clock');
    assert.equal(result.body, undefined, 'upload contents must never be echoed');
  }
});

test('upload counts chunked requests without relying on Content-Length', async () => {
  const chunks = [randomBytes(17_013), randomBytes(70_009), randomBytes(3)];
  const response = await request('/api/upload', {
    headers: { 'Content-Type': 'application/octet-stream' }, chunks,
  });
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.text).receivedBytes, chunks.reduce((sum, chunk) => sum + chunk.length, 0));
});

test('declared oversized uploads return 413 before waiting for their body', async () => {
  const response = await request('/api/upload', {
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '4000001' },
  });
  assert.equal(response.status, 413);
  assert.match(response.headers['cache-control'], /no-store/);
});

test('chunked oversized uploads return 413 based on bytes actually received', async () => {
  const response = await request('/api/upload', {
    headers: { 'Content-Type': 'application/octet-stream' },
    chunks: [Buffer.alloc(2_000_000), Buffer.alloc(2_000_001)],
  });
  assert.equal(response.status, 413);
});

test('empty uploads are rejected with 400', async () => {
  const response = await fetch(`${base}/api/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(),
  });
  assert.equal(response.status, 400);
  await response.arrayBuffer();
});

test('unsupported media types and compressed upload bodies return 415', async () => {
  for (const headers of [
    { 'Content-Type': 'application/json' },
    { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip' },
  ]) {
    const response = await fetch(`${base}/api/upload`, { method: 'POST', headers, body: 'binary-data' });
    assert.equal(response.status, 415);
    await response.arrayBuffer();
  }
});

test('cross-site uploads are rejected instead of becoming a public CORS relay', async () => {
  for (const headers of [
    { Origin: 'https://unrelated.example' },
    { Origin: base, 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    const response = await fetch(`${base}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', ...headers },
      body: 'data',
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    await response.arrayBuffer();
  }
});

test('measurement API methods are explicitly constrained', async () => {
  for (const [path, method, allow] of [
    ['/api/ping', 'POST', 'GET'],
    ['/api/info', 'POST', 'GET'],
    ['/api/upload', 'GET', 'POST'],
  ]) {
    const response = await fetch(`${base}${path}`, { method });
    assert.equal(response.status, 405);
    assert.match(response.headers.get('allow'), new RegExp(allow));
    await response.arrayBuffer();
  }
});

test('missing API and payload routes return 404 without an HTML app fallback', async () => {
  for (const path of ['/api/missing', '/assets/payloads/missing.bin', '/package.json', '/.git/config']) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(await response.text(), /<title>[^<]*KLERO/);
  }
});

test('aborting an in-flight upload closes its server-side request', async () => {
  const observed = new Promise((resolve) => {
    server.once('request', (req) => {
      req.once('aborted', () => resolve(req));
    });
  });
  const req = http.request(`${base}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '1000000' },
  });
  req.on('error', () => {});
  req.write(randomBytes(16_384));
  await new Promise((resolve) => setTimeout(resolve, 50));
  req.destroy();
  let deadline;
  try {
    const received = await Promise.race([
      observed,
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('Server did not observe upload cancellation')), 1_000); }),
    ]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(received.aborted, true);
    assert.equal(received.destroyed, true);
    assert.equal(received.listenerCount('data'), 0, 'upload data handlers should be removed after cancellation');
  } finally {
    clearTimeout(deadline);
  }
});

test('request bursts trigger 429 with Retry-After instead of unlimited function work', async () => {
  let limited;
  for (let index = 0; index < 140; index += 1) {
    const response = await fetch(`${base}/api/ping?burst=${index}`);
    await response.arrayBuffer();
    if (response.status === 429) {
      limited = response;
      break;
    }
    assert.equal(response.status, 200);
  }
  assert.ok(limited, 'per-instance rate limiter should reject a sustained local burst');
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.match(limited.headers.get('cache-control'), /no-store/);
});

test('a stalled upload times out and removes all of its stream listeners', async () => {
  const req = new PassThrough();
  const before = Object.fromEntries(['data', 'end', 'error', 'aborted', 'close'].map(event => [event, req.listenerCount(event)]));
  const pending = countUploadBytes(req, { timeoutMs: 15 });
  req.write(Buffer.from('partial'));
  // Keep the test event loop alive; production deadline timers intentionally unref.
  await Promise.all([
    assert.rejects(pending, error => error.status === 408 && error.code === 'UPLOAD_TIMEOUT'),
    new Promise(resolve => setTimeout(resolve, 25)),
  ]);
  for (const event of Object.keys(before)) assert.equal(req.listenerCount(event), before[event], event);
  assert.equal(req.isPaused(), true);
  req.destroy();
});

test('a claimed Content-Length must match the bytes actually read', async () => {
  const req = new PassThrough();
  const pending = countUploadBytes(req, { expectedBytes: 100, timeoutMs: 100 });
  req.end(Buffer.from('short'));
  await assert.rejects(pending, error => error.status === 400 && error.code === 'INCOMPLETE_BODY');
  assert.equal(req.listenerCount('data'), 0);
});

test('invalid Content-Length strings are rejected before consuming uploads', () => {
  for (const length of ['-1', 'NaN', '1.5', '1e6', '9007199254740992']) {
    assert.throws(() => validateUploadHeaders({ headers: {
      'content-type': 'application/octet-stream', 'content-length': length,
    } }), error => error.status === 400);
  }
});

test('the process-local rate limiter bounds memory and expires old clients', () => {
  const limiter = createRateLimiter({ windowMs: 1_000, maxEntries: 2 });
  assert.equal(limiter.check('ping', 'a', 2, 0).allowed, true);
  assert.equal(limiter.check('ping', 'a', 2, 100).allowed, true);
  assert.equal(limiter.check('ping', 'a', 2, 200).allowed, false);
  assert.equal(limiter.check('ping', 'b', 2, 200).allowed, true);
  assert.equal(limiter.check('ping', 'c', 2, 200).allowed, false);
  assert.equal(limiter.size, 2);
  assert.equal(limiter.check('ping', 'c', 2, 1_200).allowed, true);
  assert.equal(limiter.size, 1);
});

test('private and documentation addresses are not presented as public IPs', () => {
  for (const address of [
    '127.0.0.1', '10.2.3.4', '192.168.0.1', '100.64.0.1', '203.0.113.1',
    '::1', 'fe80::1', 'fc00::1', '2001:db8::1', '2001:0db8::1', '::ffff:127.0.0.1', 'invalid',
  ]) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});

test('the upload burst guard allows one parallel test yet still rejects sustained repeated work', async () => {
  let successes = 0;
  let rejected;
  for (let index = 0; index < 190; index += 1) {
    const response = await fetch(base + '/api/upload?rate-check=' + index, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array([index % 256]),
    });
    const body = await response.json();
    if (response.status === 429) {
      rejected = response;
      assert.equal(body.error, 'RATE_LIMITED');
      break;
    }
    assert.equal(response.status, 200);
    assert.equal(body.receivedBytes, 1);
    successes += 1;
  }
  assert.ok(successes >= 80, 'a fresh full phase needs room for its 80-request total cap');
  assert.ok(rejected, 'a per-instance upload limit remains mandatory');
  assert.ok(Number(rejected.headers.get('retry-after')) > 0);
});
