import { fetchConnectionInfo } from './speedtest.js';
import { locationSnapshot, locationLabel } from './location-context.js';
import { detectNetwork, loadNetworkPreference, providerSnapshot } from './network-context.js';
import { saveVideoResult, copyVideoResult, validateVideoResult } from './video-history.js';
import './static-page.js';
import { runVideoTest, qualifies, withVideoLock, videoFailureMessage } from './video-test.js';
const $ = id => document.getElementById(id);
const video = $('test-video');
let active = null, latestResult = null;
$('video-copy').addEventListener('click', async () => {
  if (!latestResult) return;
  try { await copyVideoResult(latestResult); $('video-save-status').textContent = 'Hasil disalin'; }
  catch (error) { $('video-save-status').textContent = error.message; }
});
const seconds = ms => Number.isFinite(ms) ? `${(ms / 1000).toLocaleString('id-ID', {maximumFractionDigits: 2})} dtk` : '—';
const cancel = () => active?.abort();
$('video-cancel').addEventListener('click', cancel);
window.addEventListener('pagehide', cancel);
window.addEventListener('offline', cancel);
document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
$('video-start').addEventListener('click', async () => {
  if (active) return;
  const controller = new AbortController(); active = controller;
  $('video-start').disabled = true; $('video-cancel').hidden = false;
  latestResult = null; $('video-copy').disabled = true; $('video-save-status').textContent = '';
  $('video-results').hidden = true; $('video-player').hidden = false;
  $('video-progress').value = 0; $('video-state').textContent = 'Menyiapkan video…';
  const execute = async () => {
    const timestamp = new Date().toISOString();
    const selection = loadNetworkPreference();
    let info = null;
    try { info = await fetchConnectionInfo({ signal: controller.signal }); } catch { /* Connection metadata is optional. */ }
    if (controller.signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
    const client = info?.client;
    const network = detectNetwork(selection, navigator, client);
    const location = locationSnapshot(client);
    const provider = providerSnapshot(client);
    const result = await runVideoTest(video, {
      signal: controller.signal,
      onLevel: level => { $('video-state').textContent = `Menguji ${level}p…`; $('video-progress').value = 0; },
      onProgress: p => { $('video-progress').value = p.progress; },
    });
    $('video-resolution').textContent = result.resolution ? `${result.resolution}p${result.resolution === 2160 ? ' (4K)' : ''}` : 'Belum memenuhi';
    $('video-load').textContent = seconds(result.sample?.startupMs);
    $('video-buffer').textContent = result.sample?.startupMs == null ? '—' : `${result.sample.bufferCount} kali · ${seconds(result.sample.bufferMs)}`;
    $('video-sample-label').textContent = result.sample ? `Waktu muat dan buffering pada ${result.sample.resolution}p` : 'Belum ada sampel';
    const list = $('video-levels'); list.replaceChildren();
    for (const sample of result.results) {
      const row = document.createElement('tr');
      const status = qualifies(sample) ? 'Lulus' : videoFailureMessage(sample.reason);
      for (const value of [`${sample.resolution}p`, seconds(sample.startupMs), sample.startupMs === null ? '—' : `${sample.bufferCount} kali · ${seconds(sample.bufferMs)}`, status]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
      list.append(row);
    }
    if (controller.signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
    $('video-location').textContent = locationLabel(location, 'Tidak tersedia');
    latestResult = validateVideoResult({ ...result, id: globalThis.crypto?.randomUUID?.() || `video-${Date.now()}`, timestamp, location, provider, network });
    if (latestResult) {
      const saved = saveVideoResult(latestResult);
      $('video-copy').disabled = false;
      $('video-save-status').textContent = saved.warning || 'Hasil tersimpan di Results';
    } else $('video-save-status').textContent = 'Belum ada pemutaran yang dapat disimpan';
    $('video-results').hidden = false;
    $('video-state').textContent = result.resolution ? 'Tes video selesai' : videoFailureMessage(result.sample?.reason);
  };
  try {
    await withVideoLock(navigator.locks, controller.signal, execute, () => {
      $('video-state').textContent = 'Ada pengujian lain yang sedang berjalan';
    });
  } catch (error) {
    $('video-state').textContent = controller.signal.aborted || error?.name === 'AbortError'
      ? 'Tes dibatalkan'
      : error?.name === 'SecurityError'
        ? 'Browser membatasi akses tes. Buka KLERO langsung di tab browser'
        : 'Tes video gagal dimulai. Muat ulang halaman dan coba lagi';
    if (!controller.signal.aborted) console.warn('KLERO video test:', error?.name || 'Error');
  }
  finally { active = null; $('video-start').disabled = false; $('video-cancel').hidden = true; $('video-player').hidden = true; }
});
