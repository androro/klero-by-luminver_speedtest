import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('English locale covers shared labels and number formatting', async () => {
  globalThis.location = {search:'?lang=en'};
  try {
    const {t, locale, translateNote} = await import('../public/js/i18n.js');
    const {formatNumber} = await import('../public/js/utils.js');
    const {videoBufferLabel} = await import('../public/js/video-history.js');
    assert.equal(locale, 'en-US');
    assert.equal(t(' Siap '), ' Ready ');
    assert.equal(t('A provider name'), 'A provider name');
    assert.equal(formatNumber(1234.56), '1,234.56');
    assert.equal(videoBufferLabel({startupMs:50, bufferMs:1500, bufferCount:1}), '1 × · 1.50 s');
    assert.match(translateNote('Batas payload download tercapai.'), /download payload limit/);
  } finally { delete globalThis.location; }
});
test('Preferences load before page modules on all four pages', async () => {
  for (const page of ['index','about','video','results']) {
    const html = await readFile(new URL('../public/'+page+'.html', import.meta.url),'utf8');
    assert.match(html, /winter\.css[\s\S]+preferences\.js[\s\S]+type="module"/);
  }
});
