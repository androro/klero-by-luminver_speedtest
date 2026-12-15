# KLERO v1.2.2 — Laporan perubahan dan pengujian

> Arsip hasil pengujian sebelum rebranding; nama produk ditulis sebagai KLERO untuk konsistensi. Angka dan metode historis tetap sama.

Baseline: ZIP v1.2.1 diekstrak ulang, tanpa perubahan API server atau algoritme ping/download/upload. Runtime lokal Node.js v22.16.0; target deployment tetap 24.x.

## Perubahan

- `public/js/connection-preview.js`: satu request metadata idle, deduplikasi, pembatalan, dan pencegahan respons kedaluwarsa menimpa hasil yang lebih baru.
- `public/js/speedtest.js`: fungsi `fetchConnectionInfo` bersama memakai validasi dan timeout yang sudah ada. Tidak ada perubahan algoritme metrik atau profil.
- `public/js/app.js`: lookup otomatis saat halaman pertama dibuka, pemulihan koneksi online atau halaman dari cache navigasi; tidak ada polling, tidak ada lookup preview saat tes aktif. GO membatalkan dan menunggu preview aktif sebelum controller berjalan; Initialize tetap memperbarui data. Offline/error memiliki status eksplisit, dan waktu pengujian tetap belum ada sampai GO.
- `public/index.html`: versi baru, status koneksi aria-live, dan pemberitahuan privasi untuk lookup otomatis sebelum GO.
- `tests/connection-preview.test.mjs`: enam tes baru. Suite browser opsional diperbarui agar mengharapkan hanya GET /api/info sebelum GO.

## Hasil

`npm run build`: lulus. `npm test`: 141/141 lulus, tanpa gagal, skip, atau cancel. 135 tes baseline tetap lulus. Enam tes baru mencakup deduplikasi, data metadata tervalidasi tanpa memulai controller, pemulihan setelah error, abort dan penantian cleanup, respons lama diabaikan, pembatalan sebelum request dimulai, serta integrasi HTTP lokal yang hanya mengakses /api/info. Tidak ada pengukuran internet dalam tes lokal ini.

## Batas verifikasi

Browser interaktif, visual, dan deployment Vercel belum diuji untuk v1.2.2. Suite browser opsional hanya diperiksa sintaksnya. Token IPinfo produksi tidak tersedia; integrasi lookup nyata belum diuji. Backend tetap memerlukan IPINFO_TOKEN agar provider/ASN tersedia; IP dan server tergantung header Vercel aktual. Tidak ada IP/provider yang disimpan dalam history. Lookup otomatis dapat mengirim IP publik pengguna ke IPinfo saat halaman dibuka; pemberitahuan privasi telah diperbarui.
