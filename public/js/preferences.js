import { english, preference, t } from './i18n.js';

const root = document.documentElement;
if (english) {
  root.lang = 'en';
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.data.trim()) node.data = t(node.data);
  }
  for (const attr of ['aria-label', 'aria-valuetext', 'title', 'alt', 'content']) {
    for (const el of document.querySelectorAll('[' + attr + ']')) {
      el.setAttribute(attr, t(el.getAttribute(attr)));
    }
  }
  document.querySelector('meta[property="og:locale"]')?.setAttribute('content', 'en_US');
}

const tools = document.createElement('div');
tools.className = 'preferences';
document.querySelector('.header-inner').append(tools);
function button(label, title) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.title = title;
  el.setAttribute('aria-label', title);
  tools.append(el);
  return el;
}
const winter = button('❄︎', english ? 'Christmas & New Year theme' : 'Tema Natal dan Tahun Baru');
const lang = button(english ? 'ID' : 'EN', english ? 'Switch to Indonesian' : 'Ganti ke bahasa Inggris');
function applyTheme(enabled) {
  root.classList.toggle('winter', enabled);
  winter.setAttribute('aria-pressed', String(enabled));
}
applyTheme(preference('winter') !== 'off');
winter.onclick = () => {
  const enabled = !root.classList.contains('winter');
  applyTheme(enabled);
  try { localStorage.setItem('klero:winter', enabled ? 'on' : 'off'); } catch {}
};
const test = document.querySelector('.test-layout');
if (test) {
  const sync = () => { lang.disabled = test.getAttribute('aria-busy') === 'true'; };
  new MutationObserver(sync).observe(test, { attributes: true, attributeFilter: ['aria-busy'] });
  sync();
}
lang.onclick = () => {
  if (test?.getAttribute('aria-busy') === 'true') return;
  const next = english ? 'id' : 'en';
  const url = new URL(location.href);
  try {
    localStorage.setItem('klero:lang', next);
    url.searchParams.delete('lang');
  } catch { url.searchParams.set('lang', next); }
  if (url.href === location.href) location.reload();
  else location.replace(url);
};
// Carry the language between pages even if browser storage is blocked.
if (location.search && english) {
  for (const link of document.querySelectorAll('a[href^="/"]')) {
    const url = new URL(link.href);
    url.searchParams.set('lang', 'en');
    link.href = url;
  }
}

// Two clipped snow fields keep flakes behind the instrument and outside the header.
for (const host of [document.body, document.querySelector('.gauge-panel')]) {
  if (!host) continue;
  const snow = document.createElement('div');
  snow.className = 'snowfall';
  snow.setAttribute('aria-hidden', 'true');
  host.prepend(snow);
}
