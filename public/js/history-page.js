import { t } from './i18n.js';
import { locationLabel } from './location-context.js';
import { clearVideoHistory, copyVideoResult, loadVideoHistory, VIDEO_HISTORY_KEY, videoResolutionLabel, videoSeconds, videoBufferLabel } from './video-history.js';
import './static-page.js';
import { clearHistory, copyResult, HISTORY_KEY, loadHistory } from './results.js';
import { networkLabel, providerLabel } from './network-context.js';
import { formatDate, formatNumber } from './utils.js';
const $ = id => document.getElementById(id);
const lifetime = new AbortController();
const listenerOptions = { signal: lifetime.signal };
let history = [], videoHistory = [], toastTimer;
function showToast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}

function setStorageNotice(warning) {
  $('storage-notice').textContent = warning || '';
  $('storage-notice').hidden = !warning;
}

function renderHistory(state) {
  history = state.items;

  $('history-count').textContent = String(history.length);
  $('history-table').hidden = history.length === 0;
  $('history-empty').hidden = history.length !== 0;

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
      tag.textContent = t(' · Lokal');
      dateCell.append(tag);
    }
    row.append(dateCell);
    for (const name of ['download', 'upload', 'ping', 'jitter']) {
      const cell = document.createElement('td');
      cell.textContent = formatNumber(result[name]);
      if (name === 'download' || name === 'upload') cell.className = `table-${name}`;
      if (name === 'download' && result.details?.download?.byteBasis === 'decoded-body') {
        const basis = document.createElement('small');
        basis.textContent = t('Download aplikasi');
        cell.append(document.createElement('br'), basis);
      }
      row.append(cell);
    }
    for (const [key, value] of [['network', result.network ? networkLabel(result.network) : t('Tidak tercatat')], ['provider', result.provider ? providerLabel(result.provider) : t('Tidak tercatat')]]) {
      const cell = document.createElement('td');
      cell.className = `history-${key}`;
      cell.textContent = value;
      // Insert before latency columns, matching the table header.
      row.insertBefore(cell, row.children[key === 'network' ? 3 : 4]);
    }
    const location = document.createElement('td');
    location.className = 'history-location';
    location.textContent = locationLabel(result.location);
    row.insertBefore(location, row.children[5]);
    for (const phase of ['download', 'upload']) {
      const cell = document.createElement('td');
      cell.textContent = formatNumber(result.details?.loadedLatency?.[phase]?.value);
      row.append(cell);
    }
    const action = document.createElement('td');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-quiet history-copy';
    button.dataset.copyId = result.id;
    button.textContent = t('Salin');
    button.setAttribute('aria-label', `${t('Salin hasil')} ${formatDate(result.timestamp)}`);
    action.append(button);
    row.append(action);
    fragment.append(row);
  }
  $('history-body').replaceChildren(fragment);
}

$('history-body').addEventListener('click', async event => {
  const button = event.target.closest('[data-copy-id]');
  const result = button && history.find(item => item.id === button.dataset.copyId);
  if (!result) return;
  try { await copyResult(result); showToast(t('Hasil riwayat berhasil disalin.')); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
function renderVideoHistory(state) {
  videoHistory = state.items;
  $('video-history-count').textContent = String(videoHistory.length);
  $('video-history-table').hidden = !videoHistory.length;
  $('video-history-empty').hidden = Boolean(videoHistory.length);
  const fragment = document.createDocumentFragment();
  for (const result of videoHistory) {
    const row = document.createElement('tr');
    const dateCell = document.createElement('td');
    const time = document.createElement('time');
    time.dateTime = result.timestamp; time.textContent = formatDate(result.timestamp); dateCell.append(time); row.append(dateCell);
    for (const [text, cls] of [
      [videoResolutionLabel(result), ''], [videoSeconds(result.sample?.startupMs), ''], [videoBufferLabel(result.sample), ''],
      [networkLabel(result.network), 'history-network'], [providerLabel(result.provider), 'history-provider'], [locationLabel(result.location), 'history-location'],
    ]) {
      const cell = document.createElement('td'); cell.textContent = text; cell.className = cls;
      row.append(cell);
    }
    if (!result.resolution && result.sample) { const note = document.createElement('small'); note.textContent = `${t('Diukur pada')} ${result.sample.resolution}p`; row.children[1].append(document.createElement('br'), note); }
    const action = document.createElement('td'); const button = document.createElement('button');
    button.type = 'button'; button.className = 'button button-quiet history-copy'; button.dataset.videoCopyId = result.id; button.textContent = t('Salin');
    button.setAttribute('aria-label', `${t('Salin hasil video')} ${formatDate(result.timestamp)}`); action.append(button); row.append(action); fragment.append(row);
  }
  $('video-history-body').replaceChildren(fragment);
}
function renderAll(speed = loadHistory(), video = loadVideoHistory()) {
  renderHistory(speed); renderVideoHistory(video);
  const warning = [speed.warning, video.warning].filter(Boolean).join(' ');
  setStorageNotice(warning);
  $('clear-history').disabled = !history.length && !videoHistory.length && !warning;
}
$('video-history-body').addEventListener('click', async event => {
  const button = event.target.closest('[data-video-copy-id]');
  const result = button && videoHistory.find(item => item.id === button.dataset.videoCopyId);
  if (!result) return;
  try { await copyVideoResult(result); showToast(t('Hasil video berhasil disalin.')); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
$('clear-history').addEventListener('click', () => {
  const state = clearHistory();
  const video = clearVideoHistory();
  renderAll(state, video);
  showToast([state.warning, video.warning].filter(Boolean).join(' ') || t('Riwayat speedtest dan video dihapus.'));
}, listenerOptions);
window.addEventListener('storage', event => { if (event.key === HISTORY_KEY || event.key === VIDEO_HISTORY_KEY || event.key === null) renderAll(); }, listenerOptions);
window.addEventListener('pageshow', () => renderAll(), listenerOptions);
window.addEventListener('pagehide', event => { clearTimeout(toastTimer); if (!event.persisted) lifetime.abort(); }, listenerOptions);
renderAll();
