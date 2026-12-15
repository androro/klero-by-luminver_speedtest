import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SpeedtestController, PHASES } from '../public/js/speedtest.js';

const serialTransfers = { warmup: false, initialConcurrency: 1, maxConcurrency: 1, adaptive: false };


const fastOptions = {
  ping: { sampleCount: 3, intervalMs: 0 },
  download: { ...serialTransfers, maxBytes: 1_000_000, maxRequests: 1 },
  upload: { ...serialTransfers, maxBytes: 250_000, maxRequests: 1 },
};

// These responses are deterministic controller fixtures, never application data.
function installFixture(context, { fail = null, pending = null, provider = 'Fixture Network' } = {}) {
  let clock = 0;
  const control = { fail, pending, requests: [], aborted: 0, active: 0, resolvePending: null };
  control.pendingStarted = new Promise(resolve => { control.resolvePending = resolve; });
  context.mock.method(performance, 'now', () => clock);
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url, 'https://fixture.example').pathname;
    control.requests.push(path);
    clock += 2;
    if (control.pending === path) {
      control.active += 1;
      control.resolvePending();
      return await new Promise((_, reject) => options.signal.addEventListener('abort', () => {
        control.active -= 1;
        control.aborted += 1;
        reject(options.signal.reason);
      }, { once: true }));
    }
    if (control.fail === path) {
      return { ok: false, status: 503, headers: new Headers(), body: { locked: false, async cancel() {} } };
    }
    if (path === '/api/info') {
      return { ok: true, body: null, async json() {
        return {
          status: 'ok', server: { name: 'Fixture server', region: null, platform: 'local' },
          client: { ip: '1.1.1.1', isp: provider, asn: 'AS12345', country: 'Indonesia', lookupStatus: 'ok' }, limits: { uploadMaxBytes: 250_000 },
        };
      } };
    }
    if (path === '/api/ping') {
      return { ok: true, body: null, async text() { clock += 3; return '{"status":"ok"}'; } };
    }
    if (path === '/assets/payloads/1mb.bin') {
      let delivered = false;
      return {
        ok: true, headers: new Headers({ 'Content-Type': 'application/octet-stream' }),
        body: { getReader() { return {
          async read() {
            if (delivered) { clock += 5; return { done: true }; }
            delivered = true;
            clock += 100;
            return { done: false, value: new Uint8Array(1_000_000) };
          },
          async cancel() {}, releaseLock() {},
        }; } },
      };
    }
    if (path === '/api/upload') {
      return { ok: true, body: null, async text() {
        clock += 98;
        return JSON.stringify({ status: 'ok', receivedBytes: options.body.size });
      } };
    }
    throw new Error(`Unexpected fixture request: ${path}`);
  });
  return control;
}

test('one completed controller run measures each phase in order and emits one result', async (context) => {
  const fixture = installFixture(context);
  const controller = new SpeedtestController(fastOptions);
  const phases = [];
  const completed = [];
  const failures = [];
  const connectionInfo = [];
  controller.addEventListener('info', event => connectionInfo.push(event.detail.client));
  controller.addEventListener('statechange', event => {
    if (phases.at(-1) !== event.detail.state) phases.push(event.detail.state);
  });
  controller.addEventListener('complete', event => completed.push(event.detail.result));
  controller.addEventListener('failure', event => failures.push(event.detail));
  const result = await controller.start('standard', { type: 'wifi', source: 'manual' });
  assert.deepEqual(phases, PHASES);
  assert.equal(controller.state, 'completed');
  assert.equal(controller.running, false);
  assert.equal(completed.length, 1);
  assert.equal(failures.length, 0);
  assert.equal(result, completed[0]);
  assert.equal(result.details.pingSamples.length, 3);
  assert.equal(result.details.warmupDiscarded, true);
  assert.equal(result.details.download.bytes, 1_000_000);
  assert.equal(result.details.upload.bytes, 250_000);
  assert.equal(result.ping, 5);
  assert.equal(result.jitter, 0);
  assert.equal(result.upload, 20);
  assert.equal(result.client, undefined, 'displayed IP data must not enter persisted results');
  assert.deepEqual(connectionInfo, [{ ip: '1.1.1.1', isp: 'Fixture Network', asn: 'AS12345', country: 'Indonesia', location: null, lookupStatus: 'ok' }]);
  assert.deepEqual(result.provider, { name: 'Fixture Network', asn: 'AS12345' });
  assert.deepEqual(result.location, {city:null, region:null, countryCode:null, country:'Indonesia', source:'provider-country'});
  assert.deepEqual(result.network, { type: 'wifi', source: 'manual' });
  assert.ok(!JSON.stringify(result).includes('1.1.1.1'));
  assert.equal(fixture.requests.filter(path => path === '/api/ping').length, 4);
});

test('a second start is rejected while a session is active, including during cancellation', async (context) => {
  const fixture = installFixture(context, { pending: '/api/info' });
  const controller = new SpeedtestController(fastOptions);
  const first = controller.start();
  await fixture.pendingStarted;
  assert.equal(controller.running, true);
  await assert.rejects(controller.start(), error => error.code === 'BUSY');
  assert.equal(controller.cancel(), true);
  await assert.rejects(controller.start(), error => error.code === 'BUSY');
  assert.equal(await first, null);
  assert.equal(controller.state, 'cancelled');
  assert.equal(controller.running, false);
  assert.equal(controller.cancel(), false);
  assert.equal(fixture.aborted, 1);
  assert.equal(fixture.active, 0);
});

test('cancel during an active download aborts it and never begins upload or completion', async (context) => {
  const fixture = installFixture(context, { pending: '/assets/payloads/1mb.bin' });
  const controller = new SpeedtestController(fastOptions);
  let completed = 0;
  let failures = 0;
  controller.addEventListener('complete', () => { completed += 1; });
  controller.addEventListener('failure', () => { failures += 1; });
  const pending = controller.start();
  await fixture.pendingStarted;
  assert.equal(controller.state, 'download');
  controller.cancel('Cancelled during active transfer');
  assert.equal(await pending, null);
  const countAfterCancel = fixture.requests.length;
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(fixture.requests.length, countAfterCancel, 'no request is scheduled after cancellation settles');
  assert.equal(fixture.requests.includes('/api/upload'), false);
  assert.equal(fixture.aborted, 1);
  assert.equal(fixture.active, 0);
  assert.equal(completed, 0);
  assert.equal(failures, 0, 'user cancellation is distinct from a failed measurement');
  assert.equal(controller.running, false);
});

test('a cancelled controller can run a clean new session after cleanup completes', async (context) => {
  const fixture = installFixture(context, { pending: '/api/info' });
  const controller = new SpeedtestController(fastOptions);
  const first = controller.start();
  await fixture.pendingStarted;
  controller.cancel();
  assert.equal(await first, null);
  fixture.pending = null;
  const second = await controller.start();
  assert.ok(second);
  assert.equal(controller.state, 'completed');
  assert.equal(controller.running, false);
  assert.equal(second.details.download.requests, 1);
  assert.equal(second.details.upload.requests, 1);
});

test('upload errors are visible and cannot emit a completed result', async (context) => {
  const fixture = installFixture(context, { fail: '/api/upload' });
  const controller = new SpeedtestController(fastOptions);
  const failures = [];
  let completed = 0;
  controller.addEventListener('failure', event => failures.push(event.detail));
  controller.addEventListener('complete', () => { completed += 1; });
  await assert.rejects(controller.start(), error => error.code === 'HTTP_ERROR' && error.status === 503);
  assert.equal(controller.state, 'error');
  assert.equal(controller.running, false);
  assert.equal(completed, 0);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].phase, 'upload');
  assert.equal(fixture.active, 0);
  fixture.fail = null;
  assert.ok(await controller.start(), 'a failed test must not lock the next attempt');
});

test('optional connection-info failure produces a warning while measurements still work', async (context) => {
  installFixture(context, { fail: '/api/info' });
  const controller = new SpeedtestController(fastOptions);
  const warnings = [];
  controller.addEventListener('warning', event => warnings.push(event.detail.message));
  const result = await controller.start();
  assert.ok(result);
  assert.equal(result.server.platform, 'unknown');
  assert.equal(result.server.region, null);
  assert.ok(warnings.some(message => /Informasi koneksi tidak tersedia/.test(message)));
  assert.equal(controller.state, 'completed');
});

test('a session deadline aborts requests and reports SESSION_TIMEOUT as a failure', async (context) => {
  const fixture = installFixture(context, { pending: '/api/info' });
  const controller = new SpeedtestController({ ...fastOptions, infoTimeoutMs: 500, sessionTimeoutMs: 20 });
  let completed = 0;
  controller.addEventListener('complete', () => { completed += 1; });
  await assert.rejects(controller.start(), error => error.code === 'SESSION_TIMEOUT');
  assert.equal(controller.state, 'error');
  assert.equal(controller.running, false);
  assert.equal(fixture.active, 0);
  assert.equal(fixture.aborted, 1);
  assert.equal(completed, 0);
});

test('cancelling at finalization does not publish or save a completed result', async (context) => {
  installFixture(context);
  const controller = new SpeedtestController(fastOptions);
  let completed = 0;
  controller.addEventListener('complete', () => { completed += 1; });
  controller.addEventListener('statechange', event => {
    if (event.detail.state === 'finalizing') controller.cancel();
  });
  assert.equal(await controller.start(), null);
  assert.equal(controller.state, 'cancelled');
  assert.equal(controller.running, false);
  assert.equal(completed, 0);
});


test('controller records fresh provider category without treating it as physical access type', async context => {
  installFixture(context, { provider: 'Example Fiber' });
  const controller = new SpeedtestController(fastOptions);
  let shown;
  controller.addEventListener('info', event => { shown = event.detail.network; });
  const result = await controller.start('standard', { type: 'unknown', source: 'provider', category: 'mobile' });
  assert.deepEqual(shown, { type: 'unknown', source: 'provider', category: 'broadband' });
  assert.deepEqual(result.network, shown);
  assert.deepEqual(result.provider, { name: 'Example Fiber', asn: 'AS12345' });
  assert.ok(!JSON.stringify(result).includes('1.1.1.1'));
});
