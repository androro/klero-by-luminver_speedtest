import { SpeedtestController, TEST_PROFILES, fetchConnectionInfo } from './speedtest.js';
import { createConnectionPreview } from './connection-preview.js';
import { connectionPresentation } from './connection-presentation.js';
import { Gauge } from './gauge.js';
import { LiveGraph } from './graph.js';
import { clearHistory, copyDiagnostics, copyResult, HISTORY_KEY, loadHistory, isParallelMethod, saveResult, transferActivity } from './results.js';
import { formatBytes, formatDate, formatNumber } from './utils.js';

const $ = id => document.getElementById(id);
const controller = new SpeedtestController();
const gauge = new Gauge(document.querySelector('[data-gauge]'));
const graph = new LiveGraph($('live-graph'));
const lifetime = new AbortController();
const listenerOptions = { signal: lifetime.signal };
const phases = {
  idle: ['Siap', 'Siap saat Anda siap.', 'Tekan GO untuk mulai mengukur koneksi.'],
  initializing: ['Initialize', 'Menyiapkan pengujian.', 'Memeriksa endpoint dan menyiapkan payload acak.'],
  ping: ['Ping', 'Mengukur waktu respons.', 'Satu warm-up, lalu 9 sampel RTT HTTP.'],
  jitter: ['Jitter', 'Menghitung variasi RTT.', 'Rata-rata selisih absolut antara sampel berurutan.'],
  download: ['Download', 'Mengukur download.', 'Membaca byte transfer paralel dengan satu interval pengukuran.'],
  upload: ['Upload', 'Mengukur upload.', 'Progres byte browser ditampilkan sementara; hasil akhir menunggu konfirmasi server.'],
  finalizing: ['Finalizing', 'Menyiapkan ringkasan.', 'Memvalidasi seluruh hasil pengujian.'],
  completed: ['Selesai', 'Pengujian selesai.', 'Gauge menampilkan hasil download. Semua metrik tersedia di sebelahnya.'],
  cancelled: ['Dibatalkan', 'Pengujian dibatalkan.', 'Tidak ada hasil lengkap yang disimpan. Anda dapat mencoba lagi.'],
  error: ['Terhenti', 'Pengujian tidak selesai.', 'Lihat pesan kegagalan di atas. Hasil parsial tidak disimpan.'],
};
let currentResult = null;
let history = [];
let toastTimer;
let lastState = 'idle';
let infoNotes = [];
let startPending = false;
let downloadByteBasis = null;
let warmingPhase = null;
const byteCount = new Intl.NumberFormat('id-ID');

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
  $('download-label').textContent = applicationThroughput ? 'Download aplikasi' : 'Download';
  $('download-legend').textContent = applicationThroughput ? 'Download aplikasi' : 'Download';
  $('download-card').title = applicationThroughput
    ? 'Throughput aplikasi: seluruh fase dihitung dari byte payload setelah dekompresi.'
    : downloadByteBasis ? 'Throughput body HTTP: byte sebelum dekompresi, tanpa header atau overhead transport.' : '';
  $('graph-description').textContent = `Sumbu horizontal menunjukkan waktu sejak pengujian dimulai dalam detik. Sumbu vertikal menunjukkan Mbps rata-rata berjalan sejak transfer terukur pertama pada setiap fase. Download berwarna hijau dan upload berwarna ungu. Pemanasan tidak masuk hasil. ${applicationThroughput ? 'Download memakai payload setelah dekompresi. Titik dengan basis sebelumnya telah dihapus.' : 'Download memakai ukuran body HTTP yang terukur.'} File download terkompresi menghasilkan titik setelah selesai. Upload memakai progres byte yang dilaporkan browser jika tersedia (sementara), dengan titik akhir berdasarkan ACK server. Tanpa progres browser, titik upload hanya muncul setelah ACK.`;
}

function renderDiagnostics(result) {
  const phaseCards = document.createDocumentFragment();
  const requestRows = document.createDocumentFragment();
  const stops = { duration: 'Target durasi', 'data-budget': 'Batas payload', 'request-budget': 'Batas jumlah request' };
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
      ['Interval terukur', `${formatNumber(detail.durationMs / 1000)} s`],
      ['Byte dalam hasil', `${byteCount.format(detail.bytes)} B`],
      ['Request terukur', String(detail.requests)],
      ['Puncak bersamaan', `${detail.concurrencyPeak} request`],
      ['Rata-rata request aktif', formatNumber(transferActivity(detail).averageActive)],
      ['Waktu tanpa request aktif', `${formatNumber(transferActivity(detail).idleMs / 1000)} s`],
      ['Rata-rata payload per request', formatBytes(transferActivity(detail).meanPayloadBytes)],
      ['Jumlah durasi request', `${formatNumber(detail.requestDurationSumMs / 1000)} s · bukan pembagi Mbps`],
      ['Pemanasan (di luar hasil)', warmup.requests ? `${formatBytes(warmup.bytes)} / ${formatNumber(warmup.durationMs / 1000)} s` : 'Tidak dijalankan'],
      ['Payload termasuk pemanasan', formatBytes(detail.totalTransferredBytes)],
      ['Berhenti karena', stops[detail.stopReason] || detail.stopReason || 'Tidak tersedia'],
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
      timeline.textContent = `Batas request aktif: ${detail.concurrencyTimeline.map(point => `${formatNumber(point.atMs / 1000)} s → ${point.concurrency}`).join(' · ')}.`;
      card.append(timeline);
    }
    phaseCards.append(card);
    for (const stage of ['warmup', 'measured']) {
      const transfers = stage === 'warmup' ? warmup.transfers : detail.transfers;
      for (const transfer of transfers) {
        const row = document.createElement('tr');
        if (stage === 'warmup') row.className = 'is-warmup';
        const decoded = phase === 'download' && (stage === 'warmup' ? transfer.byteSource === 'decoded-fallback' : detail.byteBasis === 'decoded-body');
        const basis = phase === 'upload' ? 'ACK server' : `${decoded ? 'Payload setelah dekompresi' : 'Body HTTP'} / ${transfer.contentEncoding}`;
        const cells = [
          label, stage === 'warmup' ? 'Pemanasan' : 'Terukur', String(transfer.requestId),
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
  $('connection-status').textContent = offline ? 'Perangkat offline' : 'Perangkat online';
  $('connection-status').title = 'Status dari browser; ketersediaan internet diverifikasi saat pengujian.';
  $('connection-status').parentElement.classList.toggle('is-offline', offline);
  if (!controller.running && !startPending) $('start-test').disabled = offline;
  if (offline && controller.running) controller.cancel('Koneksi perangkat terputus. Pengujian dibatalkan.');
}

function setStorageNotice(warning) {
  $('storage-notice').textContent = warning || '';
  $('storage-notice').hidden = !warning;
}

function renderHistory(state) {
  history = state.items;
  setStorageNotice(state.warning);
  $('history-count').textContent = String(history.length);
  $('history-table').hidden = history.length === 0;
  $('history-empty').hidden = history.length !== 0;
  $('clear-history').disabled = controller.running || (!history.length && !state.warning);
  const fragment = document.createDocumentFragment();
  for (const result of history) {
    const row = document.createElement('tr');
    const dateCell = document.createElement('td');
    const time = document.createElement('time');
    time.dateTime = result.timestamp;
    time.textContent = formatDate(result.timestamp);
    dateCell.append(time);
    if (result.server?.platform === 'local') {
      const tag = document.createElement('small');
      tag.textContent = ' · Lokal';
      dateCell.append(tag);
    }
    const method = document.createElement('small');
    method.textContent = isParallelMethod(result.details?.method) ? `Paralel adaptif${result.details.profile ? ' · ' + result.details.profile : ''}` : 'Berurutan · versi sebelumnya';
    dateCell.append(document.createElement('br'), method);
    row.append(dateCell);
    for (const name of ['download', 'upload', 'ping', 'jitter']) {
      const cell = document.createElement('td');
      cell.textContent = formatNumber(result[name]);
      if (name === 'download' || name === 'upload') cell.className = `table-${name}`;
      if (name === 'download' && result.details?.download?.byteBasis) {
        const basis = document.createElement('small');
        basis.textContent = result.details.download.byteBasis === 'decoded-body' ? 'payload setelah dekompresi' : 'body HTTP';
        cell.append(document.createElement('br'), basis);
      }
      row.append(cell);
    }
    const action = document.createElement('td');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-quiet history-copy';
    button.dataset.copyId = result.id;
    button.textContent = 'Salin';
    button.setAttribute('aria-label', `Salin hasil ${formatDate(result.timestamp)}`);
    action.append(button);
    row.append(action);
    fragment.append(row);
  }
  $('history-body').replaceChildren(fragment);
}

function resetTest() {
  currentResult = null;
  infoNotes = [];
  warmingPhase = null;
  $('result-summary').hidden = true;
  $('result-diagnostics').hidden = true;
  $('result-diagnostics').open = false;
  $('diagnostics-phases').replaceChildren();
  $('diagnostics-body').replaceChildren();
  $('error-notice').hidden = true;
  $('error-message').textContent = '';
  for (const name of ['download', 'upload', 'ping', 'jitter']) {
    $(`${name}-value`).textContent = '—';
    $(`${name}-value`).classList.remove('is-long');
    $(`${name}-detail`).textContent = 'Menunggu pengujian';
  }
  // Keep the preview visible while Initialize refreshes current connection metadata.
  $('test-time').textContent = formatDate(new Date().toISOString());
  $('graph-status').textContent = 'Menunggu transfer data';
  setDownloadBasis(null);
  $('upload-legend').textContent = 'Upload';
  gauge.reset();
  graph.reset();
}

function setState({ state, progress, message }) {
  const changed = state !== lastState;
  const [label, status, detail] = phases[state] || phases.idle;
  $('phase-label').textContent = label;
  $('progress-bar').value = progress;
  $('progress-bar').setAttribute('aria-valuetext', `Tahap ${label}; persentase menunjukkan tahapan, bukan estimasi waktu.`);
  if (changed) {
    warmingPhase = null;
    $('test-status').textContent = status;
    $('test-detail').textContent = message || detail;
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
  $('clear-history').disabled = running || (!history.length && $('storage-notice').hidden);
  document.querySelector('.test-layout').setAttribute('aria-busy', String(running));
  document.querySelector('.graph-panel').classList.toggle('is-live', running && ['download', 'upload'].includes(state));
  for (const name of ['download', 'upload', 'ping', 'jitter']) {
    $(`${name}-card`).classList.toggle('is-active', state === name);
  }
  const stageOrder = { initializing: 0, ping: 0, jitter: 0, download: 1, upload: 2, finalizing: 3, completed: 4 };
  document.querySelectorAll('[data-step]').forEach((element, index) => {
    element.classList.toggle('is-active', running && index === stageOrder[state]);
    element.classList.toggle('is-complete', (stageOrder[state] ?? -1) > index);
  });
  if (state === 'upload') $('graph-status').textContent = 'Menunggu progres upload dari browser';
  if (state === 'cancelled' || state === 'error') {
    $('graph-status').textContent = 'Transfer berhenti · sesi tidak lengkap';
    for (const name of ['download', 'upload', 'ping', 'jitter']) {
      if ($(`${name}-value`).textContent !== '—') $(`${name}-detail`).textContent = 'Sesi tidak lengkap · tidak disimpan';
    }
    $('start-test').focus({ preventScroll: true });
  }
}

async function startTest() {
  if (controller.running || startPending) return;
  startPending = true;
  const profile = profileSelect.value;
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
          $('error-message').textContent = 'Lumin Speedtest sedang berjalan di tab lain. Tunggu hingga selesai, lalu coba lagi.';
          $('error-notice').hidden = false;
          return;
        }
        started = true;
        await controller.start(profile);
      });
    } else {
      started = true;
      await controller.start(profile);
    }
  } catch (error) {
    $('error-message').textContent = error.message || 'Pengujian gagal. Silakan coba lagi.';
    $('error-notice').hidden = false;
  } finally {
    startPending = false;
    profileSelect.disabled = false;
    setConnectionStatus();
    if (!started) refreshConnectionPreview();
  }
}

controller.addEventListener('statechange', event => setState(event.detail), listenerOptions);
controller.addEventListener('pingprogress', ({ detail }) => {
  $('test-detail').textContent = detail.warmup ? 'Warm-up selesai · sampel ini tidak masuk hasil.' : `Sampel ${detail.index} dari ${detail.total} · median dihitung dari sampel terukur.`;
}, listenerOptions);
controller.addEventListener('throughputwarmup', ({ detail }) => {
  const label = detail.phase === 'download' ? 'download' : 'upload';
  if (detail.state === 'started') {
    warmingPhase = detail.phase;
    gauge.setValue(null);
    $('test-status').textContent = `Pemanasan ${label}.`;
    $('test-detail').textContent = 'Transfer nyata untuk menyiapkan pengukuran. Byte dan waktunya tidak masuk hasil Mbps.';
    $('graph-status').textContent = `Pemanasan ${label} · belum ada sampel kecepatan`;
    $(`${detail.phase}-detail`).textContent = 'Pemanasan · belum dihitung dalam hasil';
  } else {
    warmingPhase = null;
    $('test-status').textContent = `Mengukur ${label}.`;
    $('test-detail').textContent = detail.state === 'completed'
      ? `Pemanasan ${formatBytes(detail.bytes)} selesai (${formatNumber(detail.durationMs / 1000)} s). Memulai interval terukur.`
      : 'Memulai interval terukur tanpa pemanasan terpisah.';
    $('graph-status').textContent = 'Menunggu byte terukur dari transfer paralel';
  }
}, listenerOptions);
controller.addEventListener('concurrencychange', ({ detail }) => {
  if (warmingPhase) return;
  $('test-detail').textContent = `Transfer paralel adaptif · batas ${detail.concurrency} request aktif. Rata-rata memakai satu interval bersama.`;
}, listenerOptions);
controller.addEventListener('uploadactivity', ({ detail }) => {
  if (controller.state !== 'upload' || warmingPhase) return;
  $('test-detail').textContent = `${detail.activeRequests}/${detail.concurrency} request aktif · ${detail.completedRequests} selesai · ${formatBytes(detail.confirmedBytes)} diakui · ${formatNumber(detail.elapsedMs / 1000)} s`;
  $('graph-status').textContent = `${detail.activeRequests} aktif · ${formatBytes(detail.reservedBytes)} dijadwalkan · ${formatBytes(detail.confirmedBytes)} diakui server`;
}, listenerOptions);
controller.addEventListener('downloadprogress', ({ detail }) => {
  if (!detail.compressed) return;
  if (warmingPhase === 'download') {
    $('test-detail').textContent = `Pemanasan download: ${formatBytes(detail.requestDecodedBytes)} payload terbaca. Di luar hasil Mbps.`;
    return;
  }
  $('test-detail').textContent = `Payload terkompresi: ${formatBytes(detail.requestDecodedBytes)} dari ${formatBytes(detail.requestSize)} terbaca setelah dekompresi. Kecepatan diperbarui setelah file selesai.${downloadByteBasis === 'decoded-body' ? ' Mode throughput aplikasi.' : ''}`;
  $('graph-status').textContent = `${formatBytes(detail.decodedBytes)} payload terbaca setelah dekompresi · file ${detail.requests}`;
}, listenerOptions);
function renderConnectionInfo(detail) {
  const view = connectionPresentation(detail);
  $('provider-item').hidden = !view.hasProvider;
  $('connection-panel').classList.toggle('has-provider', view.hasProvider);
  $('provider-value').textContent = view.provider;
  $('provider-meta').textContent = view.providerMeta;
  $('ip-value').textContent = view.ip;
  $('server-value').textContent = view.server;
  $('server-value').title = 'Ping dan upload menuju server ini. Download memakai file statis yang dapat dilayani dari edge CDN berbeda.';
}
function renderConnectionStatus(message) {
  $('provider-item').hidden = false;
  $('connection-panel').classList.add('has-provider');
  $('provider-value').textContent = message;
  $('provider-meta').textContent = '';
  for (const id of ['ip-value', 'server-value']) $(id).textContent = message;
}
const connectionPreview = createConnectionPreview({
  load: fetchConnectionInfo,
  onLoading: () => renderConnectionStatus('Memeriksa…'),
  onInfo: renderConnectionInfo,
  onError: () => renderConnectionStatus('Tidak tersedia'),
});
function refreshConnectionPreview() {
  if (lifetime.signal.aborted || controller.running || startPending) return;
  if (navigator.onLine === false) {
    void connectionPreview.cancel();
    renderConnectionStatus('Perangkat offline');
    return;
  }
  void connectionPreview.refresh();
}
controller.addEventListener('info', ({ detail }) => {
  if (navigator.onLine !== false) renderConnectionInfo(detail);
  if (detail.server.platform === 'local') infoNotes.push('Tes lokal mengukur jalur ke server development; deploy ke Vercel untuk menguji melalui internet.');
}, listenerOptions);
controller.addEventListener('warning', ({ detail }) => { infoNotes.push(detail.message); }, listenerOptions);
controller.addEventListener('metric', ({ detail }) => {
  const { name, value, details } = detail;
  const formatted = formatNumber(value);
  $(`${name}-value`).textContent = formatted;
  $(`${name}-value`).classList.toggle('is-long', formatted.length > 7);
  if (name === 'ping') {
    $('ping-detail').textContent = `Median HTTP · ${details.sampleCount} sampel`;
    if (controller.state === 'ping') gauge.setValue(value);
  } else if (name === 'jitter') {
    $('jitter-detail').textContent = 'Rata-rata |ΔRTT| HTTP';
    gauge.setValue(value);
  } else {
    if (name === 'download') setDownloadBasis(details.byteBasis);
    const basisLabel = name === 'download' ? (details.byteBasis === 'decoded-body' ? ' payload setelah dekompresi' : ' body HTTP') : details.byteBasis === 'browser-progress' ? ' progres browser' : ' diakui server';
    const concurrency = details.concurrencyPeak ? ` · puncak ${details.concurrencyPeak} request bersamaan` : '';
    $(`${name}-detail`).textContent = `${formatBytes(details.bytes)}${basisLabel} · ${(details.durationMs / 1000).toFixed(2)} s${concurrency}${details.provisional ? ' · sementara' : ''}`;
    if (!details.provisional && controller.state === name) gauge.setValue(value);
  }
}, listenerOptions);
controller.addEventListener('sample', ({ detail }) => {
  if (detail.phase === 'download') {
    if (detail.resetPhase) graph.clearPhase('download');
    setDownloadBasis(detail.byteBasis);
    $('test-detail').textContent = detail.byteBasis === 'decoded-body'
      ? 'Throughput aplikasi: seluruh fase download memakai payload setelah dekompresi.'
      : detail.compressed ? 'File selesai. Rata-rata memakai byte body HTTP sebelum dekompresi dan satu interval bersama.'
        : 'Byte transfer paralel dihitung dengan satu interval bersama. Angka menunjukkan rata-rata berjalan.';
  } else {
    if (detail.byteBasis === 'browser-progress') {
      $('upload-legend').textContent = 'Upload (progres browser)';
      $('test-detail').textContent = `Progres sementara browser: ${formatBytes(detail.bytes)} · ${formatBytes(detail.confirmedBytes)} diakui server. Hasil akhir hanya memakai ACK.`;
    } else {
      $('test-detail').textContent = 'Rata-rata memakai byte yang diakui server sejak request terukur pertama. Request yang belum diakui tidak menambah byte hasil.';
    }
  }
  gauge.setValue(detail.mbps);
  graph.addPoint(detail);
  const label = detail.phase === 'download' ? (detail.byteBasis === 'decoded-body' ? 'Payload setelah dekompresi' : 'Body HTTP') : detail.byteBasis === 'browser-progress' ? 'Progres browser (sementara)' : 'Dikonfirmasi server';
  const concurrency = Number.isInteger(detail.activeRequests) ? ` · ${detail.activeRequests} aktif` : '';
  $('graph-status').textContent = `${label} ${formatBytes(detail.bytes)} · ${detail.requests} request${concurrency}`;
}, listenerOptions);
controller.addEventListener('failure', ({ detail }) => {
  $('error-message').textContent = detail.error.message;
  $('error-notice').hidden = false;
  if ($('ip-value').textContent === 'Memeriksa…') $('ip-value').textContent = 'Tidak tersedia';
  if ($('server-value').textContent === 'Memeriksa…') $('server-value').textContent = 'Tidak tersedia';
}, listenerOptions);
controller.addEventListener('complete', ({ detail }) => {
  currentResult = detail.result;
  // Include local-test context in copied/history results, without saving client IP.
  if (currentResult.server.platform === 'local') currentResult.notes.unshift(infoNotes.find(note => note.startsWith('Tes lokal')));
  currentResult.notes = currentResult.notes.filter(Boolean);
  gauge.setPhase('completed');
  gauge.setValue(currentResult.download);
  const { download, upload } = currentResult.details;
  const applicationThroughput = download.byteBasis === 'decoded-body';
  const totalPayload = download.totalTransferredBytes + upload.totalTransferredBytes;
  const warmupBytes = download.warmup.bytes + upload.warmup.bytes;
  const duration = (currentResult.details.elapsedMs / 1000).toFixed(1);
  $('test-detail').textContent = applicationThroughput
    ? 'Gauge menampilkan throughput aplikasi untuk download, berdasarkan payload setelah dekompresi.'
    : 'Gauge menampilkan hasil download berdasarkan byte body HTTP. Semua metrik tersedia di sebelahnya.';
  $('graph-status').textContent = applicationThroughput
    ? 'Rata-rata fase · download memakai payload setelah dekompresi · selesai'
    : `Rata-rata fase · puncak ${download.concurrencyPeak} request download / ${upload.concurrencyPeak} upload`;
  if (upload.liveProgress) $('graph-status').textContent += ' · titik akhir upload: ACK server';
  $('summary-title').textContent = 'Pengujian selesai.';
  $('summary-detail').textContent = `Download ${formatBytes(download.bytes)} ${applicationThroughput ? 'payload setelah dekompresi (throughput aplikasi)' : 'body HTTP'} dan upload ${formatBytes(upload.bytes)} diakui server. Total payload ${formatBytes(totalPayload)}, termasuk pemanasan ${formatBytes(warmupBytes)} yang tidak masuk hasil. Pengujian selesai dalam ${duration} detik. ${currentResult.notes.join(' ')}`;
  $('result-summary').hidden = false;
  $('copy-result').disabled = false;
  renderDiagnostics(currentResult);
  renderHistory(saveResult(currentResult));
}, listenerOptions);

$('start-test').addEventListener('click', startTest, listenerOptions);
$('test-again').addEventListener('click', () => {
  document.getElementById('speedtest').scrollIntoView({ behavior: 'auto' });
  startTest();
}, listenerOptions);
$('cancel-test').addEventListener('click', () => {
  if (controller.cancel()) {
    $('cancel-test').disabled = true;
    $('test-status').textContent = 'Menghentikan transfer…';
    $('test-detail').textContent = 'Menutup request dan stream yang masih aktif.';
  }
}, listenerOptions);
$('copy-result').addEventListener('click', async () => {
  if (!currentResult) return;
  try { await copyResult(currentResult); showToast('Hasil berhasil disalin.'); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
$('copy-diagnostics').addEventListener('click', async () => {
  if (!currentResult) return;
  try { await copyDiagnostics(currentResult); showToast('Rincian transfer berhasil disalin tanpa IP atau payload.'); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
$('history-body').addEventListener('click', async event => {
  const button = event.target.closest('[data-copy-id]');
  const result = button && history.find(item => item.id === button.dataset.copyId);
  if (!result) return;
  try { await copyResult(result); showToast('Hasil riwayat berhasil disalin.'); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
$('clear-history').addEventListener('click', () => {
  if (controller.running) return;
  const state = clearHistory();
  renderHistory(state);
  showToast(state.warning || 'Riwayat pengujian dihapus.');
}, listenerOptions);
window.addEventListener('online', () => {
  setConnectionStatus();
  refreshConnectionPreview();
}, listenerOptions);
window.addEventListener('offline', () => {
  void connectionPreview.cancel();
  renderConnectionStatus('Perangkat offline');
  setConnectionStatus();
}, listenerOptions);
window.addEventListener('storage', event => {
  if (event.key === HISTORY_KEY || event.key === null) renderHistory(loadHistory());
}, listenerOptions);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && controller.running) controller.cancel('Tab menjadi tidak aktif. Ulangi pengujian di tab aktif agar waktu pengukuran konsisten.');
}, listenerOptions);
window.addEventListener('pagehide', event => {
  void connectionPreview.cancel();
  controller.cancel('Halaman ditutup.');
  clearTimeout(toastTimer);
  if (!event.persisted) {
    gauge.destroy(); graph.destroy(); lifetime.abort();
  }
}, listenerOptions);

window.addEventListener('pageshow', event => {
  if (event.persisted) { setConnectionStatus(); refreshConnectionPreview(); }
}, listenerOptions);

const updateNav = () => {
  const hash = ['#speedtest', '#results', '#about'].includes(location.hash) ? location.hash : '#speedtest';
  document.querySelectorAll('.nav-link').forEach(link => {
    const active = link.getAttribute('href') === hash;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
  });
};
window.addEventListener('hashchange', updateNav, listenerOptions);
renderHistory(loadHistory());
setConnectionStatus();
updateNav();
refreshConnectionPreview();
