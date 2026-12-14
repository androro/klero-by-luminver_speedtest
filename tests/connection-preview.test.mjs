import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createDevServer } from '../scripts/dev.mjs';
import { createConnectionPreview } from '../public/js/connection-preview.js';
import { fetchConnectionInfo, SpeedtestController } from '../public/js/speedtest.js';

const defer = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const setup = load => {
  const events = [];
  const preview = createConnectionPreview({ load, onLoading: () => events.push('loading'), onInfo: info => events.push(info), onError: () => events.push('unavailable') });
  return { preview, events };
};

test('idle preview coalesces simultaneous checks and renders a validated connection', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(new URL(url, 'https://example.test').pathname);
    return Response.json({ status: 'ok', server: { name: 'Fixture', region: 'sin1', platform: 'vercel' }, client: { ip: '1.1.1.1', isp: 'Fixture Network', asn: 'AS123', country: 'Indonesia', lookupStatus: 'ok' } });
  });
  const { preview, events } = setup(fetchConnectionInfo);
  const controller = new SpeedtestController();
  const pending = preview.refresh();
  assert.equal(preview.refresh(), pending);
  await pending;
  assert.deepEqual(urls, ['/api/info']);
  assert.equal(events[1].client.isp, 'Fixture Network');
  assert.equal(events[1].server.region, 'sin1');
  assert.equal(controller.running, false);
  assert.equal(controller.state, 'idle');
});

test('failed preview settles with unavailable status and can be retried', async () => {
  let count = 0;
  const { preview, events } = setup(async () => { if (++count === 1) throw new Error('offline'); return 'new info'; });
  await preview.refresh();
  await preview.refresh();
  assert.deepEqual(events, ['loading', 'unavailable', 'loading', 'new info']);
});

test('GO can await cancelled preview before starting the actual controller', async () => {
  const ready = defer(); let active = false;
  const { preview, events } = setup(({ signal }) => new Promise((_, reject) => {
    active = true; ready.resolve();
    signal.addEventListener('abort', () => { active = false; reject(signal.reason); }, { once: true });
  }));
  const pending = preview.refresh(); await ready.promise;
  await preview.cancel(); await pending;
  assert.equal(active, false);
  assert.deepEqual(events, ['loading']);
});

test('late cancelled response cannot overwrite newer connection information', async () => {
  const late = defer(); const ready = defer(); let calls = 0;
  const { preview, events } = setup(async () => { if (++calls === 1) { ready.resolve(); return late.promise; } return 'new network'; });
  preview.refresh(); await ready.promise;
  const cancelled = preview.cancel();
  await preview.refresh(); late.resolve('old network'); await cancelled;
  assert.deepEqual(events, ['loading', 'loading', 'new network']);
});

test('cancel before initial microtask does not send a request', async () => {
  let calls = 0;
  const { preview, events } = setup(async () => { calls++; });
  preview.refresh(); await preview.cancel();
  assert.equal(calls, 0); assert.deepEqual(events, []);
});

test('real HTTP idle preview requests metadata only, without starting a speedtest', async t => {
  const server = createDevServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const requests = []; const base = `http://127.0.0.1:${server.address().port}`; const nativeFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, init) => { const absolute = new URL(url, base); requests.push(absolute.pathname); return nativeFetch(absolute, init); });
  try {
    const { preview, events } = setup(fetchConnectionInfo);
    await preview.refresh();
    assert.deepEqual(requests, ['/api/info']);
    assert.equal(events[1].server.platform, 'local');
    assert.equal(events[1].client.ip, null);
    assert.equal(events[1].client.lookupStatus, 'no-public-ip');
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
