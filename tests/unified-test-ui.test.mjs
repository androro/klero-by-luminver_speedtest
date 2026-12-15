import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const load = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const speed = load('index.html'), video = load('video.html'), css = load('css/responsive.css'), components = load('css/components.css'), js = load('js/video-page.js');
const connection = html => html.match(/<section id="connection-panel"[\s\S]*?<\/section>/)?.[0];
test('both instruments share identical connection panel, stylesheet and controls', () => {
  assert.ok(connection(speed)); assert.equal(connection(video), connection(speed));
  for (const html of [speed,video]) {
    for (const cls of ['test-layout is-compact','panel gauge-panel','phase-badge','go-button','cancel-button','test-state','test-progress','metrics-grid','metric-card','result-summary','summary-actions']) assert.ok(html.includes(cls),cls);
    assert.match(html,/data-test-state="idle"/);
    assert.match(html,/class="go-button"[^>]*>GO<\/button>/);
    assert.match(html,/href="\/css\/responsive.css"/);
  }
  assert.match(css,/:is\(#speedtest, #video-test\) \.gauge-wrap/);
  assert.match(components,/:is\(#progress-bar, #video-progress\)/);
});
test('video idle markup has no visible player or empty result, and has complete DOM bindings', () => {
  for (const id of ['video-player','video-readout','video-cancel','video-results','video-summary','video-method']) assert.match(video,new RegExp(`id="${id}"[^>]* hidden(?:[ >])`));
  const ids = [...video.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for (const match of js.matchAll(/\$\('([^']+)'\)/g)) assert.ok(ids.includes(match[1]),match[1]);
  assert.deepEqual([...video.matchAll(/data-video-step="(\d+)"/g)].map(m=>Number(m[1])),[360,720,1080,1440,2160]);
});
test('video lifecycle uses shared metadata preference and only shows editing for non-browser detection', () => {
  assert.match(js,/createConnectionPreview\(\{load:fetchConnectionInfo/);
  assert.match(js,/await preview.cancel\(\);\s*await withVideoLock/);
  assert.match(js,/\$\('network-edit'\)\.hidden = network\.source === 'browser'/);
  assert.match(js,/saveNetworkPreference\(selection\)/);
  assert.match(js,/\$\('video-results'\)\.hidden = !completed/);
  assert.match(js,/\$\('video-player'\)\.hidden = !running/);
  assert.match(js,/onProgress: p => \{ \$\('video-progress'\)\.value = p\.progress/);
});
