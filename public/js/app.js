import { t, english, locale, translateNote } from './i18n.js';
import { locationLabel } from './location-context.js';
import { detectNetwork, networkPresentation, loadNetworkPreference, saveNetworkPreference } from './network-context.js';
import { renderQuality } from './quality.js';
import { SpeedtestController, TEST_PROFILES, fetchConnectionInfo } from './speedtest.js';
import { createConnectionPreview } from './connection-preview.js';
import { connectionPresentation } from './connection-presentation.js';
import { Gauge } from './gauge.js';
import { LiveGraph } from './graph.js';
import { copyDiagnostics, copyResult, saveResult, transferActivity } from './results.js';
import { formatBytes, formatDate, formatNumber } from './utils.js';

const $ = id => document.getElementById(id);
const controller = new SpeedtestController({ loadedLatency: true });
const gauge = new Gauge(document.querySelector('[data-gauge]'));
const graph = new LiveGraph($('live-graph'));
const lifetime = new AbortController();
const listenerOptions = { signal: lifetime.signal };
const phases = {
  idle: [t('Siap'), t('Siap mengukur'), t('Tekan GO untuk memulai')],
  initializing: [t('Persiapan'), t('Menyiapkan pengujian'), ''],
  ping: ['Ping', t('Mengukur ping'), ''],
  jitter: ['Jitter', t('Mengukur jitter'), ''],
  download: ['Download', t('Mengukur download'), ''],
  upload: ['Upload', t('Mengukur upload'), ''],
  finalizing: [t('Ringkasan'), t('Menyiapkan hasil'), ''],
  completed: [t('Selesai'), t('Pengujian selesai'), ''],
  cancelled: [t('Dibatalkan'), t('Pengujian dibatalkan'), t('Silakan coba lagi')],
  error: [t('Terhenti'), t('Pengujian tidak selesai'), t('Silakan coba lagi')],
};
let currentResult = null;
let sessionNetwork = null;
let previewClient = null;
let networkPreference = loadNetworkPreference();
let toastTimer;
let lastState = 'idle';
let infoNotes = [];
let startPending = false;
let downloadByteBasis = null;
const byteCount = new Intl.NumberFormat(locale);

const profileSelect = $('test-profile');
function updateBudget() {
  const profile = TEST_PROFILES[profileSelect.value] || TEST_PROFILES.standard;
  $('test-data-budget').textContent = formatBytes(profile.download.maxBytes + profile.upload.maxBytes);
}
profileSelect.addEventListener('change', updateBudget, listenerOptions);
updateBudget();

function setDownloadBasis(byteBasis) {
  downloadByteBasis = ['encoded-body', 'decoded-body'].includes(byteBasis) ? byteBasis : null;
  const applicationThroughput = downloadByteBasis === 'decoded-body';
  $('download-label').textContent = applicationThroughput ? t('Download aplikasi') : 'Download';
  $('download-legend').textContent = applicationThroughput ? t('Download aplikasi') : 'Download';
  $('download-card').title = applicationThroughput
    ? t('Throughput aplikasi: seluruh fase dihitung dari byte payload setelah dekompresi.')
    : downloadByteBasis ? t('Throughput body HTTP: byte sebelum dekompresi, tanpa header atau overhead transport.') : '';
  $('graph-description').textContent = english ? t('graph') + ' ' + (applicationThroughput ? t('Download memakai payload setelah dekompresi. Titik dengan basis sebelumnya telah dihapus.') : t('Download memakai ukuran body HTTP yang terukur.')) : `Sumbu horizontal menunjukkan waktu sejak pengujian dimulai dalam detik. Sumbu vertikal menunjukkan Mbps rata-rata berjalan sejak transfer terukur pertama pada setiap fase. Download berwarna hijau dan upload berwarna ungu. Pemanasan tidak masuk hasil. ${applicationThroughput ? t('Download memakai payload setelah dekompresi. Titik dengan basis sebelumnya telah dihapus.') : t('Download memakai ukuran body HTTP yang terukur.')} File download terkompresi menghasilkan titik setelah selesai. Upload memakai progres byte yang dilaporkan browser jika tersedia (sementara), dengan titik akhir berdasarkan ACK server. Tanpa progres browser, titik upload hanya muncul setelah ACK.`;
}

function renderDiagnostics(result) {
  const phaseCards = document.createDocumentFragment();
  const requestRows = document.createDocumentFragment();
  const stops = { duration: t('Target durasi'), 'data-budget': t('Batas payload'), 'request-budget': t('Batas jumlah request') };
  for (const phase of ['download', 'upload']) {
    const detail = result.details[phase];
    const label = phase === 'download' ? 'Download' : 'Upload';
    const warmup = detail.warmup;
    const card = document.createElement('section');
    card.className = `diagnostics-phase phase-${phase}`;
    const heading = document.createElement('h3');
    heading.textContent = label;
    const data = document.createElement('dl');
    const values = [
      [t('Latency saat transfer'), Number.isFinite(result.details.loadedLatency?.[phase]?.value) ? `${formatNumber(result.details.loadedLatency[phase].value)} ms (${result.details.loadedLatency[phase].samples.length} ${t('sampel')})` : t('Sampel belum cukup')],
      [t('Interval terukur'), `${formatNumber(detail.durationMs / 1000)} s`],
      [t('Byte dalam hasil'), `${byteCount.format(detail.bytes)} B`],
      [t('Request terukur'), String(detail.requests)],
      [t('Puncak bersamaan'), `${detail.concurrencyPeak} request`],
      [t('Rata-rata request aktif'), formatNumber(transferActivity(detail).averageActive)],
      [t('Waktu tanpa request aktif'), `${formatNumber(transferActivity(detail).idleMs / 1000)} s`],
      [t('Rata-rata payload per request'), formatBytes(transferActivity(detail).meanPayloadBytes)],
      [t('Jumlah durasi request'), `${formatNumber(detail.requestDurationSumMs / 1000)} s · ${t('bukan pembagi Mbps')}`],
      [t('Pemanasan (di luar hasil)'), warmup.requests ? `${formatBytes(warmup.bytes)} / ${formatNumber(warmup.durationMs / 1000)} s` : t('Tidak dijalankan')],
      [t('Payload termasuk pemanasan'), formatBytes(detail.totalTransferredBytes)],
      [t('Berhenti karena'), stops[detail.stopReason] || detail.stopReason || t('Tidak tersedia')],
    ];
    for (const [name, value] of values) {
      const term = document.createElement('dt');
      term.textContent = name;
      const description = document.createElement('dd');
      description.textContent = value;
      data.append(term, description);
    }
    card.append(heading, data);
    if (detail.concurrencyTimeline?.length) {
      const timeline = document.createElement('p');
      timeline.className = 'diagnostics-timeline';
      timeline.textContent = `${t('Batas request aktif:')} ${detail.concurrencyTimeline.map(point => `${formatNumber(point.atMs / 1000)} s → ${point.concurrency}`).join(' · ')}.`;
      card.append(timeline);
    }
    phaseCards.append(card);
    for (const stage of ['warmup', 'measured']) {
      const transfers = stage === 'warmup' ? warmup.transfers : detail.transfers;
      for (const transfer of transfers) {
        const row = document.createElement('tr');
        if (stage === 'warmup') row.className = 'is-warmup';
        const decoded = phase === 'download' && (stage === 'warmup' ? transfer.byteSource === 'decoded-fallback' : detail.byteBasis === 'decoded-body');
        const basis = phase === 'upload' ? t('ACK server') : `${decoded ? t('Payload setelah dekompresi') : t('Body HTTP')} / ${transfer.contentEncoding}`;
        const cells = [
          label, stage === 'warmup' ? t('Pemanasan') : t('Terukur'), String(transfer.requestId),
          byteCount.format(transfer.bytes), byteCount.format(transfer.decodedBytes ?? transfer.bytes),
          formatNumber(transfer.startMs / 1000), formatNumber(transfer.endMs / 1000),
          formatNumber(transfer.durationMs), formatNumber(transfer.headersMs),
          Number.isFinite(transfer.serverReadMs) ? formatNumber(transfer.serverReadMs) : '—', basis,
        ];
        for (const value of cells) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        requestRows.append(row);
      }
    }
  }
  $('diagnostics-phases').replaceChildren(phaseCards);
  $('diagnostics-body').replaceChildren(requestRows);
  $('result-diagnostics').hidden = false;
}

function showToast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}

function setConnectionStatus() {
  const offline = navigator.onLine === false;
  $('connection-status').textContent = offline ? t('Perangkat offline') : t('Perangkat online');
  $('connection-status').title = t('Status koneksi perangkat');
  $('connection-status').parentElement.classList.toggle('is-offline', offline);
  if (!controller.running && !startPending) $('start-test').disabled = offline;
  if (offline && controller.running) controller.cancel(t('Koneksi perangkat terputus. Pengujian dibatalkan.'));
}

// Reveal measurement surfaces only when a test is active or has completed.
function updateTestView(state) {
  const active = !['idle', 'cancelled', 'error'].includes(state);
  const complete = state === 'completed';
  const telemetry = document.querySelector('.telemetry-stack');
  const revealGraph = active && telemetry.hidden;
  document.querySelector('.test-layout').classList.toggle('is-compact', !active);
  // Keep the gauge at the same location when results are revealed.
  document.querySelector('.test-layout').dataset.testState = state;
  document.querySelector('.page-heading').hidden = true;
  telemetry.hidden = !active;
  $('connection-quality').hidden = !complete;
  document.querySelector('.measurement-note').hidden = !complete;
  if (revealGraph) graph.resize();
}

function resetTest() {
  currentResult = null;
  renderQuality($('connection-quality'), null);
  updateTestView('initializing');
  infoNotes = [];
  $('result-summary').hidden = true;
  $('result-diagnostics').hidden = true;
  $('result-diagnostics').open = false;
  $('diagnostics-phases').replaceChildren();
  $('diagnostics-body').replaceChildren();
  $('error-notice').hidden = true;
  $('error-message').textContent = '';
  $('error-message').title = '';
  for (const name of ['download', 'upload', 'ping', 'jitter']) {
    $(`${name}-value`).textContent = '—';
    $(`${name}-value`).classList.remove('is-long');
  }
  for (const phase of ['download', 'upload']) {
    $(`${phase}-latency-value`).textContent = '—';
    $(`${phase}-latency-value`).parentElement.title = t('Belum diukur');
  }
  $('diagnostics-notes').hidden = true;
  $('diagnostics-notes').textContent = '';
  // Keep the preview visible while Initialize refreshes current connection metadata.
  $('test-time').textContent = formatDate(new Date().toISOString());
  $('graph-status').textContent = t('Belum ada pengujian');
  setDownloadBasis(null);
  $('upload-legend').textContent = 'Upload';
  gauge.reset();
  graph.reset();
}

function setState({ state, progress }) {
  const changed = state !== lastState;
  if (changed) updateTestView(state);
  const [label, status, detail] = phases[state] || phases.idle;
  $('phase-label').textContent = label;
  $('progress-bar').value = progress;
  document.querySelector('.test-layout').dataset.testState = state;
  $('progress-bar').setAttribute('aria-valuetext', `${t('Tahap')} ${label}; ${t('persentase menunjukkan tahapan, bukan estimasi waktu.')}`);
  if (changed) {
    $('test-status').textContent = status;
    $('test-detail').textContent = detail;
    $('test-detail').hidden = !detail;
    if (state === 'cancelled' || state === 'error') gauge.reset();
    else if (state !== 'completed') gauge.setValue(null);
    gauge.setPhase(state);
    graph.setPhase(state);
    lastState = state;
  }
  const running = !['idle', 'completed', 'cancelled', 'error'].includes(state);
  profileSelect.disabled = running || startPending;
  $('start-test').hidden = running;
  $('start-test').disabled = running || navigator.onLine === false;
  $('cancel-test').hidden = !running;
  $('cancel-test').disabled = false;
  $('test-again').disabled = running;
  setNetworkControlsDisabled(running || startPending);
  document.querySelector('.test-layout').setAttribute('aria-busy', String(running));
  const graphLive = running && ['download', 'upload'].includes(state);
  document.querySelector('.graph-panel').classList.toggle('is-live', graphLive);
  $('graph-live-label').textContent = graphLive ? 'Live' : state === 'completed' ? t('Selesai') : ['cancelled', 'error'].includes(state) ? t('Terhenti') : t('Siap');
  for (const name of ['download', 'upload', 'ping', 'jitter']) {
    $(`${name}-card`).classList.toggle('is-active', state === name);
  }
  const stageOrder = { initializing: 0, ping: 0, jitter: 0, download: 1, upload: 2, finalizing: 3, completed: 4 };
  document.querySelectorAll('[data-step]').forEach((element, index) => {
    element.classList.toggle('is-active', running && index === stageOrder[state]);
    element.classList.toggle('is-complete', (stageOrder[state] ?? -1) > index);
  });
  if (state === 'download' || state === 'upload') $('graph-status').textContent = t('Pengujian berlangsung');
  if (state === 'cancelled' || state === 'error') {
    $('graph-status').textContent = t('Pengujian tidak selesai');
    for (const name of ['download', 'upload', 'ping', 'jitter', 'download-latency', 'upload-latency']) {
      $(`${name}-value`).textContent = '—';
    }
    $('start-test').focus({ preventScroll: true });
  }
}

function publicError(error) {
  if (error?.code === 'RATE_LIMIT' || error?.code === 'BUSY') return t('Terlalu banyak pengujian. Tunggu sebentar, lalu coba lagi.');
  if (error?.code === 'TIMEOUT') return t('Tidak ada respons selama beberapa saat. Periksa koneksi atau coba lagi.');
  if (error?.code === 'SESSION_TIMEOUT') return t('Tes mencapai batas 10 menit. Coba profil Hemat.');
  return t('Pengujian gagal. Periksa koneksi internet, lalu coba lagi.');
}

async function startTest() {
  if (controller.running || startPending) return;
  startPending = true;
  const profile = profileSelect.value;
  sessionNetwork = detectNetwork(networkPreference, navigator, previewClient);
  renderNetwork(sessionNetwork);
  closeNetworkEditor();
  setNetworkControlsDisabled(true);
  profileSelect.disabled = true;
  resetTest();
  let started = false;
  try {
    await connectionPreview.cancel();
    if (lifetime.signal.aborted || navigator.onLine === false) return;
    // Same-origin Web Locks also prevent another tab running a competing test.
    if (navigator.locks?.request) {
      await navigator.locks.request('lumin-speedtest:measurement', { ifAvailable: true }, async lock => {
        if (!lock) {
          setState({ state: 'error', progress: 0 });
          $('error-message').textContent = t('KLERO sedang berjalan di tab lain. Tunggu hingga selesai, lalu coba lagi.');
          $('error-notice').hidden = false;
          return;
        }
        started = true;
        await controller.start(profile, sessionNetwork);
      });
    } else {
      started = true;
      await controller.start(profile, sessionNetwork);
    }
  } catch (error) {
    $('error-message').textContent = publicError(error);
    $('error-message').title = translateNote(error.message) || '';
    $('error-notice').hidden = false;
  } finally {
    startPending = false;
    profileSelect.disabled = false;
    setNetworkControlsDisabled(false);
    updateNetworkPreview();
    setConnectionStatus();
    if (!started) {
      updateTestView('idle');
      refreshConnectionPreview();
    }
  }
}

controller.addEventListener('statechange', event => setState(event.detail), listenerOptions);
controller.addEventListener('throughputwarmup', ({ detail }) => {
  if (detail.state === 'started') {
    gauge.setValue(null);
    $('test-status').textContent = `${t('Menyiapkan')} ${detail.phase}`;
  } else {
    $('test-status').textContent = `${t('Mengukur')} ${detail.phase}`;
  }
}, listenerOptions);
function renderConnectionInfo(detail) {
  previewClient = detail.client ?? null;
  const view = connectionPresentation(detail);
  $('provider-item').hidden = !view.hasProvider;
  $('connection-panel').classList.toggle('has-provider', view.hasProvider);
  $('provider-value').textContent = view.provider;
  $('provider-meta').textContent = view.providerMeta;
  $('ip-value').textContent = view.ip;
  $('location-value').textContent = view.location;
  $('server-value').textContent = view.server;
  $('server-value').title = t('Ping dan upload menuju server ini. Download memakai file statis yang dapat dilayani dari edge CDN berbeda.');
  updateNetworkPreview();
}
function renderConnectionStatus(message) {
  previewClient = null;
  $('provider-item').hidden = false;
  $('connection-panel').classList.add('has-provider');
  $('provider-value').textContent = message;
  $('provider-meta').textContent = '';
  for (const id of ['ip-value', 'server-value', 'location-value']) $(id).textContent = message;
  updateNetworkPreview();
}
const connectionPreview = createConnectionPreview({
  load: fetchConnectionInfo,
  onLoading: () => renderConnectionStatus(t('Memeriksa…')),
  onInfo: renderConnectionInfo,
  onError: () => renderConnectionStatus(t('Tidak tersedia')),
});
function refreshConnectionPreview() {
  if (lifetime.signal.aborted || controller.running || startPending) return;
  if (navigator.onLine === false) {
    void connectionPreview.cancel();
    renderConnectionStatus(t('Perangkat offline'));
    return;
  }
  void connectionPreview.refresh();
}
controller.addEventListener('info', ({ detail }) => {
  sessionNetwork = detail.network;
  renderNetwork(sessionNetwork);
  if (navigator.onLine !== false) renderConnectionInfo(detail);
  if (detail.server.platform === 'local') infoNotes.push(t('Tes lokal mengukur jalur ke server development; deploy ke Vercel untuk menguji melalui internet.'));
}, listenerOptions);
controller.addEventListener('warning', ({ detail }) => { infoNotes.push(detail.message); }, listenerOptions);
controller.addEventListener('loadedlatency', ({ detail }) => {
  const element = $(`${detail.phase}-latency-value`);
  element.textContent = formatNumber(detail.latency?.value);
  element.parentElement.title = detail.latency?.value != null ? t('Waktu respons saat transfer berlangsung') : t('Sampel belum cukup');
}, listenerOptions);
controller.addEventListener('metric', ({ detail }) => {
  const { name, value, details } = detail;
  const formatted = formatNumber(value);
  $(`${name}-value`).textContent = formatted;
  $(`${name}-value`).classList.toggle('is-long', formatted.length > 7);
  if (name === 'download') setDownloadBasis(details.byteBasis);
  if (name === 'upload') $('upload-value').title = details.provisional ? t('Perkiraan sementara; hasil akhir setelah pengujian selesai') : t('Hasil akhir upload');
  if (name === 'ping' || name === 'jitter' || (!details.provisional && controller.state === name)) gauge.setValue(value);
}, listenerOptions);
controller.addEventListener('sample', ({ detail }) => {
  if (detail.phase === 'download') {
    if (detail.resetPhase) graph.clearPhase('download');
    setDownloadBasis(detail.byteBasis);
  }
  gauge.setValue(detail.mbps);
  graph.addPoint(detail);
  $('graph-status').textContent = t('Pengujian berlangsung');
}, listenerOptions);
controller.addEventListener('failure', ({ detail }) => {
  $('error-message').textContent = publicError(detail.error);
  $('error-message').title = translateNote(detail.error.message);
  $('error-notice').hidden = false;
  if ($('ip-value').textContent === t('Memeriksa…')) $('ip-value').textContent = t('Tidak tersedia');
  if ($('server-value').textContent === t('Memeriksa…')) $('server-value').textContent = t('Tidak tersedia');
}, listenerOptions);
controller.addEventListener('complete', ({ detail }) => {
  currentResult = detail.result;
  // Include local-test context in copied/history results, without saving client IP.
  if (currentResult.server.platform === 'local') currentResult.notes.unshift(infoNotes.find(note => note.startsWith(t('Tes lokal'))));
  currentResult.notes = currentResult.notes.filter(Boolean);
  gauge.setPhase('completed');
  gauge.setValue(currentResult.download);
  const { download } = currentResult.details;
  const duration = formatNumber(currentResult.details.elapsedMs / 1000);
  $('test-detail').hidden = true;
  $('graph-status').textContent = t('Pengujian selesai');
  $('summary-title').textContent = t('Pengujian selesai');
  $('summary-detail').textContent = `${t('Selesai dalam')} ${duration} ${t('detik. Hasil tersimpan di browser.')}`;
  if (download.byteBasis === 'decoded-body') $('summary-detail').textContent += t(' Hasil download berdasarkan data yang diterima aplikasi.');
  if (currentResult.details.download.shortMeasurement || currentResult.details.upload.shortMeasurement) $('summary-detail').textContent += t(' Tes berlangsung singkat; hasil dapat kurang stabil.');
  if (currentResult.server.platform === 'local') $('summary-detail').textContent += t(' Ini adalah pengujian lokal.');
  $('diagnostics-notes').textContent = currentResult.notes.map(translateNote).join(' ');
  $('diagnostics-notes').hidden = !currentResult.notes.length;
  $('result-summary').hidden = false;
  $('copy-result').disabled = false;
  renderDiagnostics(currentResult);
  renderQuality($('connection-quality'), currentResult);
  $('location-value').textContent = locationLabel(currentResult.location, t('Tidak tersedia'));
  const saved = saveResult(currentResult);
  if (saved.warning) { $('summary-detail').textContent = saved.warning; showToast(saved.warning); }
}, listenerOptions);

$('start-test').addEventListener('click', startTest, listenerOptions);
$('test-again').addEventListener('click', () => {
  document.getElementById('speedtest').scrollIntoView({ behavior: 'auto' });
  startTest();
}, listenerOptions);
$('cancel-test').addEventListener('click', () => {
  if (controller.cancel()) {
    $('cancel-test').disabled = true;
    $('test-status').textContent = t('Menghentikan transfer…');
    $('test-detail').hidden = true;
  }
}, listenerOptions);
$('copy-result').addEventListener('click', async () => {
  if (!currentResult) return;
  try { await copyResult(currentResult); showToast(t('Hasil berhasil disalin.')); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
$('copy-diagnostics').addEventListener('click', async () => {
  if (!currentResult) return;
  try { await copyDiagnostics(currentResult); showToast(t('Rincian transfer berhasil disalin tanpa IP atau payload.')); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
window.addEventListener('online', () => {
  setConnectionStatus();
  refreshConnectionPreview();
}, listenerOptions);
window.addEventListener('offline', () => {
  void connectionPreview.cancel();
  renderConnectionStatus(t('Perangkat offline'));
  setConnectionStatus();
}, listenerOptions);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && controller.running) controller.cancel(t('Tab menjadi tidak aktif. Ulangi pengujian di tab aktif agar waktu pengukuran konsisten.'));
}, listenerOptions);
window.addEventListener('pagehide', event => {
  void connectionPreview.cancel();
  controller.cancel(t('Halaman ditutup.'));
  clearTimeout(toastTimer);
  if (!event.persisted) {
    gauge.destroy(); graph.destroy(); lifetime.abort();
  }
}, listenerOptions);

window.addEventListener('pageshow', event => {
  if (event.persisted) { setConnectionStatus(); refreshConnectionPreview(); }
}, listenerOptions);

// Keep previously shared hash URLs working, while using actual static pages.
function legacyRoute() {
  if (location.hash === '#results') location.replace('/results.html');
  else if (location.hash === '#about') location.replace('/about.html');
}
function renderNetwork(network) {
  const view = networkPresentation(network);
  $('network-value').textContent = view.label;
  $('network-hint').textContent = view.hint;
  // Only a directly reported physical connection is certain enough to hide editing.
  const detected = network?.source === 'browser';
  $('network-edit').hidden = detected;
  if (detected) closeNetworkEditor();
}
function updateNetworkPreview() {
  if (controller.running || startPending) return;
  renderNetwork(detectNetwork(networkPreference, navigator, previewClient));
}
function setNetworkControlsDisabled(disabled) {
  $('network-select').disabled = disabled;
  $('network-edit').disabled = disabled;
}
function closeNetworkEditor() {
  $('network-select').hidden = true;
  $('network-edit').setAttribute('aria-expanded', 'false');
}
$('network-select').value = networkPreference;
$('network-edit').addEventListener('click', () => {
  if (controller.running || startPending) return;
  if (!$('network-select').hidden) { closeNetworkEditor(); return; }
  $('network-select').hidden = false;
  $('network-edit').setAttribute('aria-expanded', 'true');
  $('network-select').focus();
}, listenerOptions);
$('network-select').addEventListener('change', () => {
  if (controller.running || startPending) return;
  networkPreference = $('network-select').value;
  const persisted = saveNetworkPreference(networkPreference);
  updateNetworkPreview();
  closeNetworkEditor();
  if (!$('network-edit').hidden) $('network-edit').focus({ preventScroll: true });
  if (!persisted) showToast(t('Pilihan berlaku untuk halaman ini saja.'));
}, listenerOptions);
$('network-select').addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeNetworkEditor(); $('network-edit').focus(); }
}, listenerOptions);
for (const connection of new Set([navigator.connection, navigator.mozConnection, navigator.webkitConnection])) {
  connection?.addEventListener?.('change', updateNetworkPreview, listenerOptions);
}
window.addEventListener('hashchange', legacyRoute, listenerOptions);
legacyRoute();
setConnectionStatus();
updateNetworkPreview();
refreshConnectionPreview();
