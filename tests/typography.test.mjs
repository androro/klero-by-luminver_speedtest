import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareFonts } from '../scripts/prepare-fonts.mjs';

test('Geist families are configured across shared CSS and canvas', async () => {
  const css = await readFile(new URL('../public/css/main.css', import.meta.url), 'utf8');
  const graph = await readFile(new URL('../public/js/graph.js', import.meta.url), 'utf8');
  assert.match(css, /@import url\("\/assets\/fonts\/geist\/wght\.css"\)/);
  assert.match(css, /--font: "Geist Variable"/);
  assert.match(css, /--mono: "Geist Mono Variable"/);
  assert.match(graph, /ctx\.font = '11px "Geist Mono Variable"/);
});

test('Font preparation copies stylesheet, referenced assets and license from a fixture package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'klero-font-test-'));
  try {
    for (const font of ['geist', 'geist-mono']) {
      const source = join(root, 'node_modules', '@fontsource-variable', font);
      await mkdir(join(source, 'files'), { recursive: true });
      await writeFile(join(source, 'wght.css'), '@font-face { src: url(./files/example.woff2) format("woff2"); }');
      await writeFile(join(source, 'files', 'example.woff2'), 'fixture only; not a font');
      await writeFile(join(source, 'LICENSE'), 'fixture license');
    }
    await prepareFonts(root);
    for (const font of ['geist', 'geist-mono']) {
      const destination = join(root, 'public', 'assets', 'fonts', font);
      assert.match(await readFile(join(destination, 'wght.css'), 'utf8'), /@font-face/);
      assert.equal(await readFile(join(destination, 'files', 'example.woff2'), 'utf8'), 'fixture only; not a font');
      assert.equal(await readFile(join(destination, 'LICENSE.txt'), 'utf8'), 'fixture license');
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('Font preparation reports missing packages instead of silently shipping a broken build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'klero-font-test-'));
  try { await assert.rejects(prepareFonts(root), /npm install/); }
  finally { await rm(root, { recursive: true, force: true }); }
});
