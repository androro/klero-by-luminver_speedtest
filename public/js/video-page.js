import './static-page.js';
import { runVideoTest, qualifies } from './video-test.js';
const $ = id => document.getElementById(id);
const video = $('test-video');
let active = null;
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
  $('video-results').hidden = true; $('video-player').hidden = false;
  $('video-progress').value = 0; $('video-state').textContent = 'Menyiapkan video…';
  const execute = async () => {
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
      const status = qualifies(sample) ? 'Lulus' : sample.reason === 'timeout' ? 'Waktu habis' : sample.reason === 'media-error' || sample.reason === 'playback-blocked' ? 'Gagal diputar' : 'Belum lancar';
      for (const value of [`${sample.resolution}p`, seconds(sample.startupMs), sample.startupMs === null ? '—' : `${sample.bufferCount} kali · ${seconds(sample.bufferMs)}`, status]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
      list.append(row);
    }
    $('video-results').hidden = false;
    $('video-state').textContent = result.resolution ? 'Tes video selesai' : 'Belum ada resolusi yang memenuhi kriteria';
  };
  try {
    if (navigator.locks?.request) await navigator.locks.request('lumin-speedtest:measurement', { ifAvailable: true, signal: controller.signal }, async lock => {
      if (!lock) { $('video-state').textContent = 'Ada pengujian lain yang sedang berjalan'; return; }
      await execute();
    }); else await execute();
  } catch (error) { $('video-state').textContent = controller.signal.aborted ? 'Tes dibatalkan' : 'Tes video tidak dapat diselesaikan'; }
  finally { active = null; $('video-start').disabled = false; $('video-cancel').hidden = true; $('video-player').hidden = true; }
});
