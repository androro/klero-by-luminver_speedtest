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
  page.on('requestfailed', request => { outstanding.delete(request); failed.push(request.failure()?.errorText); });
  await page.goto(origin);
  await page.waitForFunction(() => document.getElementById('connection-status').textContent === 'Perangkat online');
  assert.equal(await page.locator('#download-value').textContent(), '—');
  assert.equal(testRequests.length, 0);
  check('Idle UI shows no invented measurements and makes no measurement requests');

  for (const width of [320, 360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const layout = await page.evaluate(() => ({
      viewport: window.innerWidth,
      width: document.documentElement.scrollWidth,
      go: document.getElementById('start-test').getBoundingClientRect().width,
      graph: document.getElementById('live-graph').getBoundingClientRect().width,
    }));
    assert.ok(layout.width <= layout.viewport + 1, `Page overflow at ${width}px: ${JSON.stringify(layout)}`);
    assert.ok(layout.go >= 44 && layout.graph > 100);
    check(`Responsive idle layout at ${width}px`);
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.click('#start-test');
  await page.waitForFunction(() => !document.getElementById('result-summary').hidden, null, { timeout: 125_000 });
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(failed.length, 0, JSON.stringify(failed));
  assert.equal(outstanding.size, 0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lumin-speedtest:history:v1')));
  assert.equal(stored.length, 1);
  const result = stored[0];
  for (const key of ['download', 'upload', 'ping', 'jitter']) assert.ok(Number.isFinite(result[key]) && result[key] >= 0);
  for (const phase of ['download', 'upload']) {
    const detail = result.details[phase];
    assert.ok(detail.bytes > 0 && detail.durationMs > 0);
    assert.ok(Math.abs(result[phase] - detail.bytes * 8 / (detail.durationMs * 1000)) < 1e-8);
  }
  assert.equal(result.details.pingSamples.length, 9);
  assert.equal(result.server.platform, 'local');
  report.result = { ...result, note: 'Local-loopback transfer evidence, not internet capacity.' };
  check('Complete real HTTP browser test, server-confirmed upload, persisted result, no console/network errors');

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Result overflow at ${width}`);
    check(`Responsive completed layout with measured values at ${width}px`);
  }
  await page.click('#copy-result');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes('Lumin Speedtest') && copied.includes('Jitter HTTP'));
  check('Copy completed result');
  await page.reload();
  await page.waitForSelector('#history-table:not([hidden])');
  assert.equal(await page.locator('#history-body tr').count(), 1);
  check('History survives reload');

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
  await page.click('#start-test');
  await page.waitForFunction(() => document.getElementById('phase-label').textContent === 'Download');
  await page.click('#cancel-test');
  await page.waitForFunction(() => document.getElementById('phase-label').textContent === 'Dibatalkan');
  const countAtCancel = testRequests.length;
  releaseHeaders(); clearTimeout(releaseOnExit);
  await page.unroute('**/assets/payloads/*.bin?*');
  await page.waitForTimeout(350);
  assert.equal(testRequests.length, countAtCancel);
  assert.equal(outstanding.size, 0);
  assert.equal(await page.locator('#history-body tr').count(), 1);
  check('Cancel stops active request, schedules no later transfers, and saves no partial history');

  const errorsBeforeFailure = errors.length;
  await page.route('**/api/ping?*', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"status":"error"}' }));
  await page.click('#start-test');
  await page.waitForSelector('#error-notice:not([hidden])');
  assert.match(await page.locator('#error-message').textContent(), /503/);
  assert.equal(await page.locator('#history-body tr').count(), 1);
  assert.equal(await page.locator('#result-summary').isVisible(), false);
  check('HTTP failure is visible and does not create a completed result', { expectedConsoleErrors: errors.length - errorsBeforeFailure });
  await page.unroute('**/api/ping?*');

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
