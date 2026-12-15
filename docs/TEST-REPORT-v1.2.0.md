# KLERO v1.2.0 — Laporan implementasi dan pengujian

> Arsip hasil pengujian sebelum rebranding; nama produk ditulis sebagai KLERO untuk konsistensi. Angka dan metode historis tetap sama.

14 Desember 2026. Baseline: ZIP v1.1.0 aktual. Node.js v22.16.0 (runtime tersedia pada lingkungan ini); konfigurasi deployment tetap Node.js 24.x. Laporan v1.1.0 diarsipkan dalam `TEST-REPORT-v1.1.0.md`.

## Benchmark yang diberikan pengguna

| Platform | Download Mbps | Upload Mbps | Ping ms |
|---|---:|---:|---:|
| Patungan | 4,70 | 0,90 | 290 |
| KLERO v1.1.0 | 293,47 | 34,86 | 259 |
| Ookla | 516,83 | 426,27 | 255 |

Hasil bukan benchmark baru versi 1.2.0. KLERO upload mengukur 48,61 MB / 11,16 detik, 27 request, puncak 8; download 255 MB / 6,95 detik, 26 request, puncak 8, batas payload. Upload tidak mencapai budget 256 MB. Source menunjukkan pipeline sudah kontinu; kebijakan ukuran payload sebelumnya dapat menyusutkan request pada latency ACK paralel. Belum diketahui kontribusi relatif gateway Vercel, jalur jaringan, buffering, dan scheduler tanpa diagnostik request produksi.

## Implementasi

- Pertahankan seluruh endpoint, konfigurasi sin1, payload statis, kompresi, HTML/CSS/JS tanpa dependency runtime, validasi ACK, timeout, cancellation, dan riwayat v1-v3.
- Upload sustained menjaga ukuran request hingga 4 MB saat ACK paralel normal, mengecilkan setelah dua ACK lambat >8 detik dengan ukuran saat ini, membesarkan saat ACK <2 detik; pilot adaptif 1–3 request dikeluarkan dari fase terukur, tetapi masuk budget.
- Scheduler mengisi slot kosong dan memilih batas concurrency berdasarkan laju ACK nyata. Probe cap juga dievaluasi, backoff ke batas sebelumnya jika throughput turun >20%.
- Pilihan profil Hemat 48 MB, Standar 512 MB (default), Performa tinggi 1.280 MB (opt-in). Maksimal 16 request upload bersamaan pada profil Performa tinggi; download maksimal 8. Batas per request 4 MB tidak berubah.
- Live diagnostics: request aktif, selesai, byte dijadwalkan, byte dikonfirmasi; ringkasan aktivitas rata-rata, idle, ukuran payload; profil dan audit v4 disalin dan disimpan. Tidak ada estimasi byte yang diklaim diterima sebelum ACK.
- Rumus utama tetap total byte terukur * 8 / (durasi fase aktual ms * 1000). Tidak mengurangi RTT atau ACK, tidak memilih angka tertinggi, tidak menjumlahkan waktu overlap. Kalibrasi bukan estimator steady-state terpisah.

## Pengujian yang dilakukan

`npm run build`: lulus. `npm test`: 125 lulus, 0 gagal, 0 skip. `node --check tests/browser.mjs`: lulus.

118 tes baseline tetap lulus (assert metode hasil controller diperbarui untuk v4, fixture v3 tetap diuji). 7 tes baru:

1. Kalibrasi 1+2 request, budget 29 MB, 9 MB pemanasan, 20 MB terukur; ukuran 4 MB tetap dipakai setelah ACK paralel 3,8 detik. Slot kosong diisi tanpa menunggu sibling. Jam fase, ACK dan aktivitas akhir diverifikasi pada jam terkontrol.
2. Cancel pilot paralel: dua request aktif dibatalkan, tidak memasuki fase terukur dan listener dilepas.
3. Integrasi HTTP nyata: 750.000 byte warm-up dan 1.000.000 byte terukur, total 1.750.000 byte cocok dengan penghitung server independen; waktu bersama dan puncak 4 diverifikasi.
4. Probe sustained di cap 6, throughput turun, kembali ke batas sebelumnya 4, tidak memutus request berjalan.
5. Profil dan batas request/data; profil invalid ditolak.
6. Integral overlap, idle gap dan rata-rata payload dihitung secara deterministik.
7. Validasi v4 tiga warm-up, copy JSON, derivasi aktivitas tanpa mempercayai field tersimpan, penolakan warm-up tidak cocok.

## Belum terverifikasi

Chromium tersedia, tetapi percobaan browser Playwright membuka server localhost menghasilkan `net::ERR_BLOCKED_BY_ADMINISTRATOR`. Tidak ada bypass; suite browser/visual/responsive, clipboard browser, dan Console/Network alur penuh belum lulus. Suite browser opsional disertakan. Runtime Node 24, Vercel production, HTTP/2/3 transport nyata, Safari/mobile, dan kecepatan internet versi 1.2.0 belum diverifikasi. Pengujian HTTP localhost menguji kode, bukan kapasitas internet.

## Deployment dan pengujian ulang

Root proyek memuat `package.json`, `vercel.json`, `api/`, `public/`. Framework Other, Node 24.x, Build `npm run build`, Output `public`, region sin1. Ganti seluruh source dengan versi 1.2.0, push branch deployment atau `npx vercel --prod` bila telah terhubung. Verifikasi About KLERO / 1.2.0. Jalankan Standar dahulu, lalu jika setuju penggunaan data, Performa tinggi. Jangan jalankan tes bersamaan; hindari pengulangan cepat yang dapat memicu limiter upload 180 request/60 s per instance. Salin JSON diagnostik, periksa rata-rata request aktif, rata-rata payload, durasi, idle, serverReadMs, dan alasan berhenti. Peningkatan Mbps belum diklaim sebelum hasil deployment diuji.
