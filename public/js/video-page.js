import { t, locale } from './i18n.js';
import { fetchConnectionInfo } from './speedtest.js';
import { locationSnapshot, locationLabel } from './location-context.js';
import { detectNetwork, loadNetworkPreference, saveNetworkPreference, networkPresentation, providerSnapshot } from './network-context.js';
import { connectionPresentation } from './connection-presentation.js';
import { createConnectionPreview } from './connection-preview.js';
import { formatDate } from './utils.js';
import { saveVideoResult, copyVideoResult, validateVideoResult } from './video-history.js';
import './static-page.js';
import { runVideoTest, qualifies, withVideoLock, videoFailureMessage } from './video-test.js';
const $ = id => document.getElementById(id);
const video = $('test-video');
const layout = document.querySelector('.test-layout');
const steps = [...document.querySelectorAll('[data-video-step]')];
let active = null, latestResult = null, previewClient = null;
let selection = loadNetworkPreference();
const seconds = ms => Number.isFinite(ms) ? `${(ms / 1000).toLocaleString(locale, {maximumFractionDigits: 2})} ${t('dtk')}` : '—';
function closeEditor() {
  $('network-select').hidden = true;
  $('network-edit').setAttribute('aria-expanded', 'false');
}
function renderNetwork(network = detectNetwork(selection, navigator, previewClient)) {
  const view = networkPresentation(network);
  $('network-value').textContent = view.label;
  $('network-hint').textContent = view.hint;
  $('network-edit').hidden = network.source === 'browser';
  if ($('network-edit').hidden) closeEditor();
}
function renderInfo(info, network) {
  previewClient = info.client ?? null;
  const view = connectionPresentation(info);
  for (const [id, value] of Object.entries({'provider-value':view.provider,'provider-meta':view.providerMeta,'ip-value':view.ip,'location-value':view.location,'server-value':view.server})) $(id).textContent = value;
  renderNetwork(network);
}
function renderInfoStatus(message) {
  previewClient = null;
  for (const id of ['provider-value','ip-value','location-value','server-value']) $(id).textContent = message;
  $('provider-meta').textContent = '';
  renderNetwork();
}
const preview = createConnectionPreview({load:fetchConnectionInfo,onLoading:()=>renderInfoStatus(t('Memeriksa…')),onInfo:renderInfo,onError:()=>renderInfoStatus(t('Tidak tersedia'))});
function refreshPreview() {
  if (active) return;
  $('video-start').disabled = navigator.onLine === false;
  $('video-again').disabled = navigator.onLine === false;
  if (navigator.onLine === false) { void preview.cancel(); renderInfoStatus(t('Perangkat offline')); return; }
  void preview.refresh();
}
$('network-select').value = selection;
$('network-edit').addEventListener('click', () => {
  if (active) return;
  if (!$('network-select').hidden) { closeEditor(); return; }
  $('network-select').hidden = false; $('network-edit').setAttribute('aria-expanded','true'); $('network-select').focus();
});
$('network-select').addEventListener('change', () => {
  if (active) return;
  selection = $('network-select').value;
  const persisted = saveNetworkPreference(selection);
  renderNetwork(); closeEditor();
  if (!$('network-edit').hidden) $('network-edit').focus({preventScroll:true});
  if (!persisted) $('network-hint').textContent += t(' · Halaman ini saja');
});
$('network-select').addEventListener('keydown', event => { if (event.key === 'Escape') { closeEditor(); $('network-edit').focus(); } });
for (const connection of new Set([navigator.connection,navigator.mozConnection,navigator.webkitConnection])) connection?.addEventListener?.('change',()=>{if(!active)renderNetwork();});
function setView(state, status, detail = '') {
  const running = state === 'running', completed = state === 'completed';
  layout.dataset.testState = state;
  layout.classList.toggle('is-compact', !running && !completed);
  layout.setAttribute('aria-busy', String(running));
  $('video-phase').textContent = ({idle:t('Siap'),running:t('Pengujian'),completed:t('Selesai'),cancelled:t('Dibatalkan'),error:t('Terhenti')})[state];
  $('video-state').textContent = status;
  $('video-detail').textContent = detail;
  $('video-player').hidden = !running;
  $('video-readout').hidden = !completed;
  $('video-start').hidden = running;
  $('video-start').disabled = running || navigator.onLine === false;
  $('video-start').textContent = completed ? 'Test again' : 'GO';
  $('video-cancel').hidden = !running;
  $('video-again').disabled = running || navigator.onLine === false;
  $('network-select').disabled = running; $('network-edit').disabled = running;
  if (running) closeEditor();
  $('video-results').hidden = !completed;
  $('video-summary').hidden = !completed;
  $('video-method').hidden = !completed;
}
$('video-copy').addEventListener('click', async () => {
  if (!latestResult) return;
  try { await copyVideoResult(latestResult); $('video-save-status').textContent = t('Hasil disalin'); }
  catch (error) { $('video-save-status').textContent = error.message; }
});
const cancel = () => active?.abort();
$('video-cancel').addEventListener('click', cancel);
window.addEventListener('pagehide', () => { cancel(); void preview.cancel(); });
window.addEventListener('offline', () => { cancel(); refreshPreview(); });
window.addEventListener('online', refreshPreview);
window.addEventListener('pageshow', event => { if(event.persisted) { selection=loadNetworkPreference(); $('network-select').value=selection; renderNetwork(); refreshPreview(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
async function start() {
  if (active || navigator.onLine === false) return;
  const controller = new AbortController(); active = controller;
  latestResult = null; $('video-copy').disabled = true; $('video-save-status').textContent = '';
  $('video-progress').value = 0; $('video-playing-level').textContent = '';
  steps.forEach(step => step.classList.remove('is-active','is-complete'));
  setView('running',t('Menyiapkan video…'));
  $('video-cancel').focus({preventScroll:true});
  const execute = async () => {
    const timestamp = new Date().toISOString();
    $('test-time').textContent = formatDate(timestamp);
    let info = null;
    try { info = await fetchConnectionInfo({ signal: controller.signal }); } catch { /* Connection metadata is optional. */ }
    if (controller.signal.aborted) throw new DOMException(t('Dibatalkan'), 'AbortError');
    const client = info?.client;
    const network = detectNetwork(selection, navigator, client);
    const location = locationSnapshot(client);
    const provider = providerSnapshot(client);
    if (info) renderInfo(info,network); else { renderInfoStatus(t('Tidak tersedia')); renderNetwork(network); }
    const result = await runVideoTest(video, {
      signal: controller.signal,
      onLevel: level => {
        $('video-state').textContent = `${t('Menguji')} ${level}p…`;
        $('video-playing-level').textContent = `${level}p${level === 2160 ? ' · 4K' : ''}`;
        $('video-progress').value = 0;
        for (const step of steps) { step.classList.toggle('is-active',Number(step.dataset.videoStep)===level); step.classList.toggle('is-complete',Number(step.dataset.videoStep)<level); }
      },
      onProgress: p => { $('video-progress').value = p.progress; },
    });
    if (controller.signal.aborted) throw new DOMException(t('Dibatalkan'), 'AbortError');
    const resolution = result.resolution ? `${result.resolution}p${result.resolution === 2160 ? ' (4K)' : ''}` : t('Belum memenuhi');
    $('video-resolution').textContent = resolution;
    $('video-resolution').classList.toggle('is-long', !result.resolution);
    $('video-gauge-value').textContent = result.resolution ? `${result.resolution}p` : t('Belum memenuhi');
    $('video-gauge-value').classList.toggle('is-long', !result.resolution);
    $('video-gauge-unit').textContent = result.resolution === 2160 ? '4K Ultra HD' : '';
    $('video-load').textContent = seconds(result.sample?.startupMs);
    $('video-buffer').textContent = result.sample?.startupMs == null ? '—' : `${result.sample.bufferCount} ${t('kali')}`;
    $('video-buffer-duration').textContent = result.sample?.startupMs == null ? '' : `Total ${seconds(result.sample.bufferMs)}`;
    $('video-sample-label').textContent = result.sample ? `${t('Metrik pada')} ${result.sample.resolution}p` : t('Belum ada sampel');
    const list = $('video-levels'); list.replaceChildren();
    for (const sample of result.results) {
      const row = document.createElement('tr');
      const status = qualifies(sample) ? t('Lulus') : t(videoFailureMessage(sample.reason));
      for (const value of [`${sample.resolution}p`, seconds(sample.startupMs), sample.startupMs === null ? '—' : `${sample.bufferCount} ${t('kali')} · ${seconds(sample.bufferMs)}`, status]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
      list.append(row);
    }
    for (const step of steps) { step.classList.remove('is-active'); step.classList.toggle('is-complete', result.results.some(sample=>sample.resolution===Number(step.dataset.videoStep)&&qualifies(sample))); }
    $('video-location').textContent = locationLabel(location, t('Tidak tersedia'));
    latestResult = validateVideoResult({ ...result, id: globalThis.crypto?.randomUUID?.() || `video-${Date.now()}`, timestamp, location, provider, network });
    if (latestResult) {
      const saved = saveVideoResult(latestResult);
      $('video-copy').disabled = false;
      $('video-save-status').textContent = saved.warning || t('Hasil tersimpan di Results');
    } else $('video-save-status').textContent = t('Belum ada pemutaran yang dapat disimpan');
    const status = result.resolution ? t('Tes video selesai') : t(videoFailureMessage(result.sample?.reason));
    $('video-summary-title').textContent = result.resolution ? t('Pengujian selesai') : t('Hasil pengujian video');
    setView('completed',status);
  };
  try {
    await preview.cancel();
    await withVideoLock(navigator.locks, controller.signal, execute, () => {
      setView('error',t('Ada pengujian lain yang sedang berjalan'),t('Silakan coba lagi'));
    });
  } catch (error) {
    const aborted = controller.signal.aborted || error?.name === 'AbortError';
    setView(aborted?'cancelled':'error',aborted?t('Tes dibatalkan'):error?.name==='SecurityError'?t('Browser membatasi akses tes. Buka KLERO langsung di tab browser'):t('Tes video gagal dimulai. Muat ulang halaman dan coba lagi'),t('Silakan coba lagi'));
    if (!aborted) console.warn('KLERO video test:', error?.name || 'Error');
  } finally {
    active = null;
    if (navigator.onLine === false) refreshPreview();
    $('video-start').focus({preventScroll:true});
  }
}
$('video-start').addEventListener('click', start);
$('video-again').addEventListener('click', start);
renderNetwork(); refreshPreview();
