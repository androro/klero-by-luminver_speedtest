# KLERO v1.3.4 — Simplified UI & loaded latency

## Perubahan
- `public/index.html`, `public/js/app.js`, `public/js/gauge.js`, `public/css/components.css`: status ringkas, hapus subteks teknis kartu, kuota/privasi ringkas, dua nilai loaded latency, pertahankan detail opsional.
- `public/js/loaded-latency.js` (baru), `public/js/speedtest.js`, `public/js/download.js`, `public/js/upload.js`: probe HTTP selama fase terukur; hook start tidak mengubah algoritme transfer, pemanasan, concurrency, budget, atau rumus Mbps.
- `public/js/results.js`, `public/js/history-page.js`, `public/results.html`: simpan sampel latency, median tervalidasi, hasil lama tetap kompatibel, salinan ringkas, diagnostik JSON tetap tersedia.
- `public/about.html`, `README.md`, `package.json`: dokumentasi, privasi, versi.
- `tests/loaded-latency.test.mjs`, `tests/browser.mjs`: pengujian tambahan dan penyesuaian ekspektasi UI.

## Verifikasi
- Node.js 22.16.0, `npm run build`: lulus.
- `npm test`: 175 lulus, 0 gagal, 0 skip (169 baseline + 6 baru).
- Probe HTTP nyata pada fase download/upload lokal, median, sampel minimum, riwayat lama, fallback kegagalan, pembatalan dan cleanup, fase terlalu singkat, salinan ringkas.
- `node --check tests/browser.mjs`: lulus.
- Chromium membuka localhost: ERR_BLOCKED_BY_ADMINISTRATOR. Layout visual desktop/mobile dan deployment produksi belum diverifikasi.
- Konfigurasi Vercel dan API tetap identik. Loaded latency mengukur RTT HTTP selama fase terukur; tidak menjamin ping ICMP atau latency ke aplikasi lain. Jika tidak cukup sampel, tampilkan —.
