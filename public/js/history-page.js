import './static-page.js';
import { clearHistory, copyResult, HISTORY_KEY, loadHistory, isParallelMethod } from './results.js';
import { networkLabel, providerLabel } from './network-context.js';
import { formatDate, formatNumber } from './utils.js';
const $ = id => document.getElementById(id);
const lifetime = new AbortController();
const listenerOptions = { signal: lifetime.signal };
let history = [], toastTimer;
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
  setStorageNotice(state.warning);
  $('history-count').textContent = String(history.length);
  $('history-table').hidden = history.length === 0;
  $('history-empty').hidden = history.length !== 0;
  $('clear-history').disabled = !history.length && !state.warning;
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
    for (const [key, value] of [['network', result.network ? networkLabel(result.network) : 'Tidak tercatat'], ['provider', result.provider ? providerLabel(result.provider) : 'Tidak tercatat']]) {
      const cell = document.createElement('td');
      cell.className = `history-${key}`;
      cell.textContent = value;
      // Insert before latency columns, matching the table header.
      row.insertBefore(cell, row.children[key === 'network' ? 3 : 4]);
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

$('history-body').addEventListener('click', async event => {
  const button = event.target.closest('[data-copy-id]');
  const result = button && history.find(item => item.id === button.dataset.copyId);
  if (!result) return;
  try { await copyResult(result); showToast('Hasil riwayat berhasil disalin.'); }
  catch (error) { showToast(error.message); }
}, listenerOptions);
$('clear-history').addEventListener('click', () => {
  const state = clearHistory();
  renderHistory(state);
  showToast(state.warning || 'Riwayat pengujian dihapus.');
}, listenerOptions);
window.addEventListener('storage', event => { if (event.key === HISTORY_KEY || event.key === null) renderHistory(loadHistory()); }, listenerOptions);
window.addEventListener('pageshow', () => renderHistory(loadHistory()), listenerOptions);
window.addEventListener('pagehide', event => { clearTimeout(toastTimer); if (!event.persisted) lifetime.abort(); }, listenerOptions);
renderHistory(loadHistory());
