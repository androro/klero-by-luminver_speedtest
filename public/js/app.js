import { SpeedtestController } from './speedtest.js';
import { Gauge } from './gauge.js';
import { LiveGraph } from './graph.js';
import { clearHistory, copyResult, HISTORY_KEY, loadHistory, saveResult } from './results.js';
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
  download: ['Download', 'Mengukur download.', 'Membaca byte payload dari koneksi HTTP secara langsung.'],
  upload: ['Upload', 'Mengukur upload.', 'Nilai berubah setelah server mengonfirmasi tiap request.'],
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

function setDownloadBasis(byteBasis) {
  downloadByteBasis = ['encoded-body', 'decoded-body'].includes(byteBasis) ? byteBasis : null;
  const applicationThroughput = downloadByteBasis === 'decoded-body';
  $('download-label').textContent = applicationThroughput ? 'Download aplikasi' : 'Download';
  $('download-legend').textContent = applicationThroughput ? 'Download aplikasi' : 'Download';
  $('download-card').title = applicationThroughput
    ? 'Throughput aplikasi: seluruh fase dihitung dari byte payload setelah dekompresi.'
    : downloadByteBasis ? 'Throughput body HTTP: byte sebelum dekompresi, tanpa header atau overhead transport.' : '';
  $('graph-description').textContent = `Sumbu horizontal menunjukkan waktu sejak pengujian dimulai dalam detik. Sumbu vertikal menunjukkan Mbps. Download berwarna hijau dan upload berwarna ungu. ${applicationThroughput ? 'Download memakai payload setelah dekompresi. Titik dengan basis sebelumnya telah dihapus.' : 'Download memakai ukuran body HTTP yang terukur.'} File download terkompresi dan upload menghasilkan titik kecepatan setelah setiap request selesai.`;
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
  $('result-summary').hidden = true;
  $('error-notice').hidden = true;
  $('error-message').textContent = '';
  for (const name of ['download', 'upload', 'ping', 'jitter']) {
    $(`${name}-value`).textContent = '—';
    $(`${name}-value`).classList.remove('is-long');
    $(`${name}-detail`).textContent = 'Menunggu pengujian';
  }
  $('provider-value').textContent = 'Belum tersedia';
  $('ip-value').textContent = 'Memeriksa…';
  $('server-value').textContent = 'Memeriksa…';
  $('test-time').textContent = formatDate(new Date().toISOString());
  $('graph-status').textContent = 'Menunggu transfer data';
  setDownloadBasis(null);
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
    $('test-status').textContent = status;
    $('test-detail').textContent = message || detail;
    if (state === 'cancelled' || state === 'error') gauge.reset();
    else if (state !== 'completed') gauge.setValue(null);
    gauge.setPhase(state);
    graph.setPhase(state);
    lastState = state;
  }
  const running = !['idle', 'completed', 'cancelled', 'error'].includes(state);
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
  if (state === 'upload') $('graph-status').textContent = 'Menunggu konfirmasi byte dari server';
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
  resetTest();
  try {
    // Same-origin Web Locks also prevent another tab running a competing test.
    if (navigator.locks?.request) {
      await navigator.locks.request('lumin-speedtest:measurement', { ifAvailable: true }, async lock => {
        if (!lock) {
          setState({ state: 'error', progress: 0 });
          $('error-message').textContent = 'Lumin Speedtest sedang berjalan di tab lain. Tunggu hingga selesai, lalu coba lagi.';
          $('error-notice').hidden = false;
          return;
        }
        await controller.start();
      });
    } else {
      await controller.start();
    }
  } catch (error) {
    $('error-message').textContent = error.message || 'Pengujian gagal. Silakan coba lagi.';
    $('error-notice').hidden = false;
  } finally {
    startPending = false;
    setConnectionStatus();
  }
}

controller.addEventListener('statechange', event => setState(event.detail), listenerOptions);
controller.addEventListener('pingprogress', ({ detail }) => {
  $('test-detail').textContent = detail.warmup ? 'Warm-up selesai · sampel ini tidak masuk hasil.' : `Sampel ${detail.index} dari ${detail.total} · median dihitung dari sampel terukur.`;
}, listenerOptions);
controller.addEventListener('downloadprogress', ({ detail }) => {
  if (!detail.compressed) return;
  $('test-detail').textContent = `Payload terkompresi: ${formatBytes(detail.requestDecodedBytes)} dari ${formatBytes(detail.requestSize)} terbaca setelah dekompresi. Kecepatan diperbarui setelah file selesai.${downloadByteBasis === 'decoded-body' ? ' Mode throughput aplikasi.' : ''}`;
  $('graph-status').textContent = `${formatBytes(detail.decodedBytes)} payload terbaca setelah dekompresi · file ${detail.requests}`;
}, listenerOptions);
controller.addEventListener('info', ({ detail }) => {
  $('provider-value').textContent = detail.client.isp || 'Tidak tersedia';
  $('ip-value').textContent = detail.client.ip || 'Tidak terdeteksi';
  const local = detail.server.platform === 'local';
  $('server-value').textContent = local ? 'Server lokal · development' : `${detail.server.name}${detail.server.region ? ` · ${detail.server.region}` : ''}`;
  $('server-value').title = 'Ping dan upload menuju server ini. Download memakai file statis yang dapat dilayani dari edge CDN berbeda.';
  if (local) infoNotes.push('Tes lokal mengukur jalur ke server development; deploy ke Vercel untuk menguji melalui internet.');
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
    const basisLabel = name === 'download' ? (details.byteBasis === 'decoded-body' ? ' payload setelah dekompresi' : ' body HTTP') : ' diakui server';
    $(`${name}-detail`).textContent = `${formatBytes(details.bytes)}${basisLabel} · ${(details.durationMs / 1000).toFixed(2)} s${details.provisional ? ' · sementara' : ''}`;
    if (!details.provisional && controller.state === name) gauge.setValue(value);
  }
}, listenerOptions);
controller.addEventListener('sample', ({ detail }) => {
  if (detail.phase === 'download') {
    if (detail.resetPhase) graph.clearPhase('download');
    setDownloadBasis(detail.byteBasis);
    $('test-detail').textContent = detail.byteBasis === 'decoded-body'
      ? 'Throughput aplikasi: seluruh fase download memakai payload setelah dekompresi.'
      : detail.compressed ? 'File selesai. Kecepatan dihitung dari ukuran body HTTP sebelum dekompresi.'
        : 'Membaca byte payload dari koneksi HTTP secara langsung.';
  }
  gauge.setValue(detail.mbps);
  graph.addPoint(detail);
  const label = detail.phase === 'download' ? (detail.byteBasis === 'decoded-body' ? 'Payload setelah dekompresi' : 'Body HTTP') : 'Dikonfirmasi server';
  $('graph-status').textContent = `${label} ${formatBytes(detail.bytes)} · ${detail.requests} request`;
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
  const transferred = download.bytes + upload.bytes;
  const duration = (currentResult.details.elapsedMs / 1000).toFixed(1);
  $('test-detail').textContent = applicationThroughput
    ? 'Gauge menampilkan throughput aplikasi untuk download, berdasarkan payload setelah dekompresi.'
    : 'Gauge menampilkan hasil download berdasarkan byte body HTTP. Semua metrik tersedia di sebelahnya.';
  $('graph-status').textContent = applicationThroughput
    ? 'Download memakai payload setelah dekompresi · selesai'
    : `${formatBytes(transferred)} body HTTP terukur · selesai`;
  $('summary-title').textContent = 'Pengujian selesai.';
  $('summary-detail').textContent = `Download ${formatBytes(download.bytes)} ${applicationThroughput ? 'payload setelah dekompresi (throughput aplikasi)' : 'body HTTP'} dan upload ${formatBytes(upload.bytes)} diakui server. Pengujian selesai dalam ${duration} detik. ${currentResult.notes.join(' ')}`;
  $('result-summary').hidden = false;
  $('copy-result').disabled = false;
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
window.addEventListener('online', setConnectionStatus, listenerOptions);
window.addEventListener('offline', setConnectionStatus, listenerOptions);
window.addEventListener('storage', event => {
  if (event.key === HISTORY_KEY || event.key === null) renderHistory(loadHistory());
}, listenerOptions);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && controller.running) controller.cancel('Tab menjadi tidak aktif. Ulangi pengujian di tab aktif agar waktu pengukuran konsisten.');
}, listenerOptions);
window.addEventListener('pagehide', event => {
  controller.cancel('Halaman ditutup.');
  clearTimeout(toastTimer);
  if (!event.persisted) {
    gauge.destroy(); graph.destroy(); lifetime.abort();
  }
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
