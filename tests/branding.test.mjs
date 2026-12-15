import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createDevServer } from '../scripts/dev.mjs';
import { HISTORY_KEY, formatResultText, loadHistory } from '../public/js/results.js';

const server = createDevServer();
let origin;
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });

for (const path of ['/', '/results.html', '/about.html']) {
  test(`KLERO branding and same-origin assets on ${path}`, async () => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<title>[^<]*KLERO by LuminVer/);
    assert.match(html, /name="application-name" content="KLERO"/);
    assert.match(html, /name="author" content="Lumin Vertikal Studio"/);
    assert.match(html, /class="brand-wordmark">klero<span class="brand-period">\.<\/span>/);
    assert.match(html, /class="brand-product">by LuminVer</);
    assert.match(html, /© 2026 Lumin Vertikal Studio/);
    assert.match(html, /property="og:site_name" content="KLERO by LuminVer"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.match(html, /rel="canonical" href="https:\/\/lumin-speedtest\.vercel\.app\//);
    assert.doesNotMatch(html, /Lumin Speedtest|LUMIN SPEEDTEST|>lumin</);
    for (const [, asset] of html.matchAll(/(?:src|href)="(\/(?:assets|css|js)\/[^"#?]+)"/g)) {
      const assetResponse = await fetch(origin + asset);
      assert.equal(assetResponse.status, 200, asset);
      assert.ok((await assetResponse.arrayBuffer()).byteLength > 0, asset);
    }
    if (path === '/') assert.match(html, /Test your connection\.<\/h1>/);
  });
}

test('New favicon, logo and social preview are served with correct MIME and dimensions', async () => {
  for (const asset of ['/assets/logo.svg', '/assets/favicon.svg']) {
    const response = await fetch(origin + asset);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^image\/svg\+xml/);
    assert.match(await response.text(), /<title>KLERO<\/title>/);
  }
  const response = await fetch(origin + '/assets/social-card.png');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  const image = Buffer.from(await response.arrayBuffer());
  assert.equal(image.subarray(1, 4).toString(), 'PNG');
  assert.equal(image.readUInt32BE(16), 1200);
  assert.equal(image.readUInt32BE(20), 630);
});

test('Rebrand keeps the pre-existing storage namespace and copied result branding', async () => {
  assert.equal(HISTORY_KEY, 'lumin-speedtest:history:v1');
  const result = { id: 'pre-rebrand-result', timestamp: '2026-12-14T00:00:00.000Z', download: 10, upload: 5, ping: 20, jitter: 2, server: { name: 'Local', region: null } };
  const storage = { getItem: key => key === 'lumin-speedtest:history:v1' ? JSON.stringify([result]) : null };
  const history = loadHistory(storage);
  assert.equal(history.warning, null);
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].download, result.download);
  assert.equal(history.items[0].upload, result.upload);
  const text = formatResultText(history.items[0]);
  assert.ok(text.startsWith('KLERO by LuminVer\n'));
  assert.match(text, /Estimasi kualitas KLERO:/);
  const app = await readFile(new URL('../public/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /navigator\.locks\.request\('lumin-speedtest:measurement'/);
});
