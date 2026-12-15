// Optional real-browser suite. This is intentionally outside `npm test`: the
// production app and Node tests have no dependencies. Install Playwright only
// when running browser tests (see README). No fixtures are shown in the product.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createDevServer } from '../scripts/dev.mjs';

let chromium;
try {
  ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright'));
} catch {
  console.error('Browser tests require Playwright. Run: npm install --no-save --package-lock=false playwright && npx playwright install chromium');
  process.exit(1);
}

const server = createDevServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const report = { timestamp: new Date().toISOString(), checks: [], result: null };
let browser;
const check = (name, details = {}) => { report.checks.push({ name, status: 'passed', ...details }); console.log(`PASS ${name}`); };

try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}),
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'id-ID' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const errors = [];
  const failed = [];
  const outstanding = new Set();
  const testRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', request => {
    if (/\/(api|assets\/payloads)\//.test(new URL(request.url()).pathname)) {
      outstanding.add(request); testRequests.push(request.url());
    }
  });
  page.on('requestfinished', request => outstanding.delete(request));
  page.on('requestfailed', request => { outstanding.delete(request); if (!new URL(request.url()).searchParams.has('loaded')) failed.push(request.failure()?.errorText); });
  await page.goto(origin);
  const fonts = await page.evaluate(async () => {
    const [sans, mono] = await Promise.all([
      document.fonts.load('400 14px "Geist Variable"'),
      document.fonts.load('400 11px "Geist Mono Variable"'),
    ]);
    return { sans: sans.some(face => face.status === 'loaded'), mono: mono.some(face => face.status === 'loaded'), body: getComputedStyle(document.body).fontFamily };
  });
  assert.ok(fonts.sans && fonts.mono && fonts.body.includes('Geist Variable'), JSON.stringify(fonts));
  check('Self-hosted Geist Sans and Geist Mono loaded');
  await page.waitForFunction(() => document.getElementById('connection-status').textContent === 'Perangkat online');
  assert.equal(await page.locator('#download-value').textContent(), '—');
  assert.equal(await page.locator('#test-data-budget').textContent(), '512 MB');
  assert.equal(await page.locator('#result-diagnostics').isVisible(), false);
  for (const selector of ['.telemetry-stack', '#connection-quality', '.page-heading', '.measurement-note', '#result-summary']) assert.equal(await page.locator(selector).isVisible(), false);
  assert.equal(await page.locator('.gauge-panel').isVisible(), true);
  assert.equal(await page.locator('#connection-panel').isVisible(), true);
  await page.waitForFunction(() => document.getElementById('server-value').textContent === 'Server lokal · development');
  assert.equal(await page.locator('#ip-value').textContent(), 'Tidak terdeteksi');
  assert.equal(await page.locator('#provider-item').isVisible(), true);
  assert.equal(await page.locator('#provider-value').textContent(), 'Tidak terdeteksi');
  assert.equal(await page.locator('#test-time').textContent(), 'Belum ada pengujian');
  assert.deepEqual(testRequests.map(url => new URL(url).pathname), ['/api/info']);
  check('Idle UI loads only connection metadata, with no measurement or invented metrics');

  for (const width of [320, 360, 375, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const layout = await page.evaluate(() => ({
      viewport: window.innerWidth,
      width: document.documentElement.scrollWidth,
      go: document.getElementById('start-test').getBoundingClientRect().width,
      graph: document.getElementById('live-graph').getBoundingClientRect().width,
    }));
    assert.ok(layout.width <= layout.viewport + 1, `Page overflow at ${width}px: ${JSON.stringify(layout)}`);
    assert.ok(layout.go >= 44 && layout.graph === 0);
    check(`Responsive idle layout at ${width}px`);
  }

  // UI fixture only: verify long IPv6/ASN display without external calls.
  await page.route('**/api/info?*', route => route.fulfill({ json: {
    status: 'ok', server: { name: 'Vercel Functions', region: 'sin1', platform: 'vercel' },
    client: { ip: '2606:4700:4700:0000:0000:0000:0000:1111', isp: 'FixtureNetworkWithAnIntentionallyVeryLongUnbrokenOrganizationName'.repeat(2), asn: 'AS12345', country: 'Indonesia', lookupStatus: 'ok' },
  } }));
  await page.reload();
  await page.waitForSelector('#provider-item:not([hidden])');
  for (const width of [320, 360, 375, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.connection-item:not([hidden])')].every(e => e.scrollWidth <= e.clientWidth + 1)), `Long IPv6/provider overflow at ${width}px`);
  }
  check('Provider and long IPv6 stay inside connection panel (UI fixture)');
  await page.unroute('**/api/info?*');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('server-value').textContent === 'Server lokal · development');
  assert.equal(await page.locator('#provider-item').isVisible(), true);
  assert.equal(await page.locator('#provider-value').textContent(), 'Tidak terdeteksi');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.click('#network-edit');
  await page.selectOption('#network-select', 'wifi');
  assert.equal(await page.locator('#network-value').textContent(), 'Wi-Fi');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('network-value').textContent === 'Wi-Fi');
  assert.equal(await page.locator('#network-select').isHidden(), true);
  await page.evaluate(async () => {
    const { LiveGraph } = await import('/js/graph.js');
    const addPoint = LiveGraph.prototype.addPoint;
    window.uploadGraphSamples = [];
    LiveGraph.prototype.addPoint = function (point) {
      if (point.phase === 'upload') window.uploadGraphSamples.push({ ...point });
      return addPoint.call(this, point);
    };
  });
  await page.click('#start-test');
  await page.waitForSelector('.telemetry-stack:not([hidden])');
  assert.equal(await page.locator('#connection-quality').isVisible(), false);
  await page.waitForFunction(() => !document.getElementById('result-summary').hidden, null, { timeout: 125_000 });
  assert.equal(await page.locator('#connection-quality').isVisible(), true);
  assert.ok(await page.locator('#live-graph').evaluate(e => e.getBoundingClientRect().width > 100));
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(failed.length, 0, JSON.stringify(failed));
  assert.equal(outstanding.size, 0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lumin-speedtest:history:v1')));
  assert.equal(stored.length, 1);
  const result = stored[0];
  assert.equal(result.details.method, 'http-rtt-and-sustained-http-v4');
  assert.deepEqual(result.network, { type: 'wifi', source: 'manual' });
  assert.equal(await page.locator('.quality-item').count(), 4);
  assert.ok((await page.locator('.quality-rating').allTextContents()).every(s => /[0-5]\/5/.test(s)));
  const uploadGraphSamples = await page.evaluate(() => window.uploadGraphSamples);
  assert.ok(uploadGraphSamples.length > 0);
  assert.equal(uploadGraphSamples.at(-1).byteBasis, 'server-ack');
  assert.equal(uploadGraphSamples.at(-1).mbps, result.upload);
  const liveSamples = uploadGraphSamples.filter(s => s.byteBasis === 'browser-progress');
  if (liveSamples.length) {
    assert.ok(liveSamples.every(s => s.confirmedBytes <= s.bytes));
    assert.equal(uploadGraphSamples.at(-1).final, true);
    assert.equal(await page.locator('#upload-legend').textContent(), 'Upload');
  }
  check('Live upload samples and final ACK agree with graph labels and persisted result', { liveSamples: liveSamples.length });

  for (const key of ['download', 'upload', 'ping', 'jitter']) assert.ok(Number.isFinite(result[key]) && result[key] >= 0);
  for (const phase of ['download', 'upload']) {
    const detail = result.details[phase];
    assert.ok(detail.bytes > 0 && detail.durationMs > 0);
    assert.ok(Math.abs(result[phase] - detail.bytes * 8 / (detail.durationMs * 1000)) < 1e-8);
    assert.equal(detail.timingBasis, 'phase-wall-clock');
    assert.ok(detail.concurrencyPeak >= 2 && detail.concurrencyPeak <= (phase === 'upload' ? 12 : 8));
    assert.equal(detail.warmup.excluded, true);
    assert.ok(detail.warmup.requests >= 1 && detail.warmup.requests <= (phase === 'upload' ? 3 : 1));
    assert.ok(detail.warmup.bytes > 0 && detail.warmup.durationMs > 0);
    assert.ok(detail.totalTransferredBytes <= 256_000_000);
    assert.equal(detail.totalTransferredBytes, (phase === 'download' ? detail.decodedBytes : detail.bytes) + detail.warmup.bytes);
    assert.ok(Math.abs(detail.durationMs - Math.max(...detail.transfers.map(item => item.endMs))) < 1e-6);
    assert.ok(detail.requestDurationSumMs > detail.durationMs, 'real browser requests must overlap');
  }
  assert.equal(result.details.pingSamples.length, 9);
  for (const phase of ['download', 'upload']) {
    const latency = result.details.loadedLatency[phase];
    assert.ok(latency.value === null || latency.samples.length >= 2);
    assert.ok(await page.locator(`#${phase}-latency-value`).isVisible());
  }
  assert.equal(result.server.platform, 'local');
  report.result = { ...result, note: 'Local-loopback transfer evidence, not internet capacity.' };
  check('Complete real HTTP browser test, server-confirmed upload, persisted result, no console/network errors');

  await page.locator('#result-diagnostics > summary').click();
  const expectedRows = ['download', 'upload'].reduce((count, phase) =>
    count + result.details[phase].requests + result.details[phase].warmup.requests, 0);
  assert.equal(await page.locator('#diagnostics-body tr').count(), expectedRows);
  assert.equal(await page.locator('#diagnostics-body tr.is-warmup').count(), result.details.download.warmup.requests + result.details.upload.warmup.requests);
  check('Request diagnostics separate warm-up and measured transfers');

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Result overflow at ${width}`);
    check(`Responsive completed layout with measured values at ${width}px`);
  }
  await page.click('#copy-result');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes('KLERO by LuminVer') && copied.includes('Jitter:'));
  assert.ok(copied.includes('Download latency:') && copied.includes('Upload latency:'));
  assert.doesNotMatch(copied, /interval bersama|ACK|Pemanasan:/);
  check('Copy completed result');
  await page.click('#copy-diagnostics');
  const diagnosticCopy = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  assert.equal(diagnosticCopy.details.method, result.details.method);
  assert.equal(diagnosticCopy.details.download.transfers.length, result.details.download.requests);
  assert.equal(diagnosticCopy.client, undefined);
  assert.ok(diagnosticCopy.details.download.transfers.every(item => item.url === undefined && item.payload === undefined));
  check('Copy bounded request diagnostics without IP, URLs, or upload contents');
  await page.click('.site-nav a[href="/results.html"]');
  await page.waitForSelector('#history-table:not([hidden])');
  assert.match(await page.locator('.history-network').textContent(), /Wi-Fi.*manual/);
  assert.equal(await page.locator('#start-test').count(), 0);
  await page.reload();
  await page.waitForSelector('#history-table:not([hidden])');
  assert.equal(await page.locator('#history-body tr').count(), 1);
  check('Separate history page survives reload and preserves network snapshot');
  await page.click('.site-nav a[href="/about.html"]');
  assert.equal(await page.locator('#quality-method').count(), 1);
  assert.equal(await page.locator('#start-test').count(), 0);
  await page.click('.site-nav a[href="/"]');
  await page.waitForFunction(() => document.getElementById('server-value').textContent === 'Server lokal · development');

  // Hold a real download request before headers to exercise UI cancellation.
  // The native-Fetch suite separately cancels a partially received HTTP stream.
  // No artificial speed values are supplied to the application.
  let releaseHeaders;
  const held = new Promise(resolve => { releaseHeaders = resolve; });
  const releaseOnExit = setTimeout(releaseHeaders, 10_000);
  await page.route('**/assets/payloads/*.bin?*', async route => {
    await held;
    await route.continue().catch(() => {});
  });
  const downloadStarted = page.waitForRequest(request => /\/assets\/payloads\/\d+mb\.bin$/.test(new URL(request.url()).pathname));
  await page.click('#start-test');
  await downloadStarted;
  await page.waitForFunction(() => document.getElementById('phase-label').textContent === 'Download');
  await page.click('#cancel-test');
  await page.waitForFunction(() => document.getElementById('phase-label').textContent === 'Dibatalkan');
  assert.equal(await page.locator('.telemetry-stack').isVisible(), false);
  assert.equal(await page.locator('#connection-quality').isVisible(), false);
  assert.equal(await page.locator('#connection-panel').isVisible(), true);
  const countAtCancel = testRequests.length;
  releaseHeaders(); clearTimeout(releaseOnExit);
  await page.unroute('**/assets/payloads/*.bin?*');
  await page.waitForTimeout(350);
  assert.equal(testRequests.length, countAtCancel);
  assert.equal(outstanding.size, 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lumin-speedtest:history:v1')).length), 1);
  check('Cancel stops active request, schedules no later transfers, and saves no partial history');

  const errorsBeforeFailure = errors.length;
  await page.route('**/api/ping?*', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"status":"error"}' }));
  await page.click('#start-test');
  await page.waitForSelector('#error-notice:not([hidden])');
  assert.match(await page.locator('#error-message').textContent(), /Pengujian gagal/);
  assert.match(await page.locator('#error-message').getAttribute('title'), /503/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lumin-speedtest:history:v1')).length), 1);
  assert.equal(await page.locator('#result-summary').isVisible(), false);
  assert.equal(await page.locator('.telemetry-stack').isVisible(), false);
  assert.equal(await page.locator('#connection-quality').isVisible(), false);
  check('HTTP failure is visible and does not create a completed result', { expectedConsoleErrors: errors.length - errorsBeforeFailure });
  await page.unroute('**/api/ping?*');

  await page.click('.site-nav a[href="/results.html"]');
  await page.click('#clear-history');
  assert.equal(await page.locator('#history-body tr').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('lumin-speedtest:history:v1')), null);
  check('Clear local history');

  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/browser-report.json', JSON.stringify(report, null, 2));
  console.log(`Browser suite complete: ${report.checks.length} checks passed. Results are in test-results/browser-report.json.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
