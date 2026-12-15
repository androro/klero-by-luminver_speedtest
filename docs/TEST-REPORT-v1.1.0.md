# KLERO — Laporan Implementasi dan Pengujian

> Arsip hasil pengujian sebelum rebranding; nama produk ditulis sebagai KLERO untuk konsistensi. Angka dan metode historis tetap sama.

Tanggal: **14 Desember 2026**. Versi aplikasi: **1.1.0**. Runtime pengujian: **Node.js v24.24.0**, Linux.

## Status rilis

**Implementasi transfer paralel selesai; 118 dari 118 tes Node lulus, tanpa gagal, dibatalkan, atau dilewati. Build lokal lulus.** Download dan upload telah dijalankan melalui HTTP nyata pada server lokal dengan native Fetch, termasuk kasus kompresi, latency terkontrol, pembatalan beberapa request, dan penanganan kegagalan.

Paket 1.1.0 belum diterbitkan ke `https://lumin-speedtest.vercel.app/` dari lingkungan pengembangan ini. Suite browser otomatis belum dijalankan karena executable browser lokal tidak tersedia. Dengan demikian, laporan ini tidak mengklaim hasil Mbps internet baru, kelulusan visual browser versi 1.1.0, atau kesetaraan dengan Ookla. Perbandingan ulang perlu dilakukan setelah deployment baru.

## Audit dan bukti awal

Paket tersimpan 1.0.1 diperiksa ulang sebelum perubahan. Seluruh **40 berkas** pada workspace cocok dengan baseline. Proyek memakai HTML/CSS/ES Modules, Node Functions, static payload 1/5/10 MB, Canvas, SVG, dan LocalStorage tanpa dependency runtime, framework frontend, database, atau repository Git yang terhubung di workspace ini.

Audit menemukan engine sebelumnya menjalankan transfer secara berurutan. Request upload kecil dan waktu menunggu respons per request dapat membatasi throughput yang teramati, terutama ketika RTT tinggi. Mengubah region saja tidak cukup membuktikan bahwa selisih dengan layanan lain akan tertutup.

Hasil yang tersedia sebelum perbaikan ini:

| Metrik/konteks | KLERO 1.0.1, hasil browser teramati | Ookla, screenshot yang diberikan pengguna |
| --- | ---: | ---: |
| Download | 95,15 Mbps | 510,56 Mbps |
| Upload | 18,34 Mbps | 518,55 Mbps |
| Latency utama | 253 ms, median RTT HTTP | 235 ms, label Ping |
| Jitter | 7,32 ms, variasi RTT HTTP | Tidak tersedia pada screenshot |
| Endpoint/server | Functions `sin1`; download dari CDN | Ace Network, Jakarta Timur |

Pengguna menyatakan kedua hasil berasal dari lingkungan browser pengujian yang sama. Screenshot juga memperlihatkan latency saat download 249 ms dan saat upload 316 ms; kedua angka tersebut tidak diperlakukan sebagai jitter. Tidak ada IP klien yang disalin ke laporan atau riwayat aplikasi. Data di atas merupakan observasi awal satu sesi, bukan eksperimen terkontrol atau hasil engine 1.1.0.

## Perubahan yang diterapkan

| Area | Implementasi 1.1.0 |
| --- | --- |
| Scheduler | Modul `transfer-pool.js` dipakai download dan upload; reservasi byte/request sebelum peluncuran. |
| Paralelisme | Awal 2 request, maksimum 8. Evaluasi berbasis laju payload selesai, bukan jumlah koneksi TCP yang diklaim. |
| Waktu throughput | Satu interval dari awal peluncuran terukur pertama sampai body/ACK terakhir selesai. Durasi request yang overlap tidak dijumlahkan sebagai pembagi. |
| Pemanasan | Satu transfer nyata hingga 1 MB per arah, dicatat terpisah, tidak masuk hasil Mbps, tetap memakai budget data/request. |
| Download | Streaming 1/5/10 MB bertahap; payload lengkap diverifikasi; penanganan gzip/Brotli dan basis encoded/decoded tetap dipertahankan. |
| Upload | Payload acak disiapkan sebelum pengukuran; potongan maksimum 4 MB, ukuran adaptif, hanya ACK sah yang menambah byte hasil. |
| Batas data | Download 256 MB + upload 256 MB, total maksimal 512 MB payload logis termasuk pemanasan. Terlihat sebelum GO. |
| Visualisasi | Gauge dan Canvas memakai rata-rata fase berjalan. Tidak ada sampel Mbps dari pemanasan atau byte upload yang belum dikonfirmasi. |
| Diagnostik | Interval fase, jumlah durasi request untuk audit, alasan berhenti, byte, peak request aktif, timeline, offset/durasi setiap transfer, dan salin JSON. |
| Endpoint upload | Menambah `readDurationMs`, hanya diagnostik waktu baca body handler; tidak menjadi waktu upload dari browser. |
| Perlindungan | Batas 4 MB/request tetap; limit upload per instance menjadi 180 request/60 detik untuk mendukung profil paralel. |
| History | Metode v3, validasi konsistensi byte/waktu/Mbps, maksimal 20 hasil; data v1/v2 tetap terbaca. |
| Region | `regions: ["sin1"]` mengikuti konfigurasi Functions yang teramati. Dapat diganti; bukan syarat engine dan bukan lokasi pasti CDN. |

API ping/info, desain dasar, logo, grafik/gauge, assets biner, perbaikan kompresi, single-session guard, Web Locks jika tersedia, dan mekanisme pembatalan tab tidak aktif tetap dipertahankan. Tidak ada pengali agar hasil mendekati screenshot Ookla atau pengurangan ping dari waktu transfer.

## Metode pengukuran

### Ping dan jitter

Ping menggunakan GET `/api/ping`, query cache-busting, `cache: no-store`, dan `performance.now()` dari sebelum request hingga respons kecil selesai dibaca. Request pertama merupakan pemanasan; median diambil dari sembilan sampel berikutnya.

Jitter adalah rata-rata selisih absolut RTT yang berurutan dalam urutan akuisisi. Metrik ini adalah variasi RTT HTTP, bukan packet jitter lapisan jaringan. Aplikasi tidak menampilkan packet loss.

### Throughput paralel

```text
Mbps = jumlah byte terukur yang sah × 8 / (durasi fase dalam ms × 1.000)
```

Durasi fase meliputi HTTP overhead, penjadwalan di antara request dalam fase, time to first byte, dan respons ACK upload. Warm-up throughput, pembentukan payload awal, ping, serta jeda antarfase dikeluarkan. Request terakhir yang masih aktif setelah target waktu selesai tetap ditunggu dan waktu akhirnya masuk hasil.

Download tanpa kompresi menghitung byte stream aktual. Untuk respons terkompresi, ukuran body sebelum dekompresi memakai Resource Timing pada URL request yang tepat, atau Content-Length yang valid. Jika metadata itu tidak tersedia, seluruh fase dihitung ulang dengan decoded bytes dan diberi label throughput aplikasi. Tidak ada pencampuran basis byte diam-diam.

Waktu akhir body dibekukan sebelum menunggu metadata Resource Timing. Penantian setelah transfer terakhir tidak memperpanjang hasil; jika penantian menunda peluncuran request berikutnya, jeda tersebut tetap berada dalam interval bersama. Ini menghindari pengurangan overhead secara selektif.

Upload hanya menambah byte setelah respons server selesai dibaca, JSON valid, dan `receivedBytes` sama dengan ukuran payload. `readDurationMs` server dicatat untuk audit saja karena gateway/runtime dapat melakukan buffering sebelum handler.

### Adaptasi dan batas

Evaluasi paralel dilakukan setelah minimal 750 ms dan setidaknya sejumlah request sesuai concurrency saat itu selesai. Percobaan pertama dapat menaikkan 2 menjadi 4. Peningkatan laju minimal 8% pada jendela berikutnya dapat menaikkan menjadi 8; penurunan lebih dari 20% menurunkan batas satu tingkat dan menghentikan percobaan kenaikan. Jika perubahannya kecil, batas ditahan. Request yang sedang berjalan tidak diputus hanya untuk menurunkan concurrency.

Adaptasi memakai payload selesai dan merupakan heuristik terbatas. Browser dapat memultipleks beberapa Fetch pada koneksi transport yang sama. Data budget yang habis cepat dapat menghentikan tes sebelum concurrency naik atau target 12/10 detik tercapai. Hasil singkat dan alasan berhenti ditampilkan.

Default keselamatan tetap mencakup timeout frontend 25 detik per transfer, timeout baca upload server 20 detik, batas sesi 120 detik, dan Function maxDuration 30 detik. Byte dan request warm-up memakai budget yang sama dengan fase terukur; download maksimal 64 request dan upload maksimal 80 request termasuk warm-up.

## Hasil pengujian

Perintah yang dijalankan:

```bash
npm run build
npm test
node --check tests/browser.mjs
```

Ringkasan suite Node:

```text
tests       118
pass        118
fail        0
cancelled   0
skipped     0
```

| Berkas suite | Tes lulus | Cakupan utama |
| --- | ---: | --- |
| `api.test.mjs` | 20 | Endpoint, validasi header/body, batas 4 MB, rate limit, timeout, informasi server, diagnostik upload. |
| `compressed-http.test.mjs` | 6 | Native Fetch gzip/Brotli, payload aktual, metadata/fallback, kompresi paralel dan pergantian basis. |
| `compression-results.test.mjs` | 7 | Persistensi/copy basis byte, label dan metadata kompresi, kompatibilitas riwayat. |
| `compression.test.mjs` | 14 | Resource Timing, Content-Length, rebase seluruh fase, cache browser, respons rusak, cleanup. |
| `controller.test.mjs` | 8 | Urutan state, satu sesi, cancel/error/timeout, info nonfatal, tidak ada hasil lengkap dari kegagalan. |
| `engine.test.mjs` | 14 | Byte/waktu stream, ping, upload ACK, fallback, kegagalan, race cancel dan sampel akhir. |
| `live-http.test.mjs` | 3 | Endpoint dan controller menyeluruh melalui HTTP lokal, formula hasil, cancellation. |
| `math-and-history.test.mjs` | 14 | Rumus Mbps, median, jitter, storage, validasi, privasi. |
| `parallel-http.test.mjs` | 13 | Overlap, interval bersama, adaptasi, budget, pemanasan, soft deadline, cancel/error/timeout semua request. |
| `parallel-results.test.mjs` | 8 | Audit v3, warm-up, history lama, konsistensi headline Mbps, JSON sanitization, batas storage. |
| `parallel-upload.test.mjs` | 11 | Upload paralel, ACK-only sampling, payload adaptif, warm-up, budget, pembatalan semua sibling, timeout/mismatch. |
| **Total** | **118** | **Semua lulus.** |

### Bukti aritmetika dan transfer nyata

Tes terkontrol dua request 1 MB yang sama-sama berlangsung selama 1 detik menghasilkan interval fase **1 detik**, jumlah durasi request **2 detik**, dan throughput **16 Mbps**. Ini contoh uji aritmetika, bukan hasil koneksi pengguna.

Pada server HTTP lokal dengan delay request yang dikendalikan, empat download masing-masing 1 MB dijalankan secara serial lalu paralel dengan byte total yang sama. Empat upload masing-masing 250 KB diuji dengan cara serupa. Kedua arah memenuhi assertion bahwa durasi paralel kurang dari 70% durasi serial dan jumlah durasi request overlap lebih dari 2,5 kali interval bersama. Assertion ini membuktikan overlap dan cara penghitungan, bukan peningkatan Mbps internet dengan persentase tertentu.

Controller aktual juga diperiksa melalui native HTTP dan diteruskan ke validator/history v3: budget download 16 MB menghasilkan 1 MB warm-up + 15 MB terukur dengan peak 2 request; upload 9 MB menghasilkan 1 MB warm-up + 8 MB terukur dengan peak 2 request. Hasil lolos `validateResult`, `saveResult`, `loadHistory`, serta `formatDiagnosticsJSON`.

### Bukti pembatalan dan error handling

Empat download aktif dibatalkan bersama; server mengamati koneksi tertutup dan tidak ada request lanjutan. Empat upload yang menunggu ACK juga dibatalkan; seluruh timer server dibersihkan. Satu request gagal HTTP 503 atau timeout menghentikan sibling request, kemudian pool menunggu seluruh cleanup sebelum menolak hasil. Sesi controller belum dapat diganti sebelum proses tersebut selesai.

Dua race condition ditemukan dan diperbaiki saat review. Pertama, chunk yang baru kembali dari `reader.read()` setelah abort kini diperiksa sebelum callback progress/speed. Kedua, ketika chunk terakhir dan EOF memiliki timestamp yang sama, sampel akhir tetap membawa jumlah request selesai serta nol request aktif. Keduanya mendapat regresi otomatis yang lulus.

### Bukti kompresi dan integritas

Penanganan versi 1.0.1 tetap berlaku. Suite mencakup ukuran encoded valid, encoded sedikit lebih besar dari decoded, Content-Length tidak valid, metadata ukuran yang hilang, body tidak lengkap/berlebih, respons HTML, cache browser, serta encoded/decoded basis yang konsisten. Transfer gzip/Brotli paralel dengan metadata campuran tetap mengganti seluruh fase ke decoded bytes ketika diperlukan.

Pembatalan melepas reader/observer/timeout, body upload tidak disimpan, header/API tetap no-store, dan tidak ada hasil lengkap yang disimpan dari sesi gagal.

### Frontend dan history

Pemeriksaan statis menemukan **70 ID HTML unik** dan seluruh **38 referensi ID langsung** pada `app.js` mempunyai elemen. Modul yang diubah lolos pemeriksaan sintaks. Detail transfer memakai elemen `details`/`summary`, tabel dengan caption/header, dan container yang bisa digulir melalui keyboard.

CSS diagnostics memakai dua kolom yang menjadi satu pada lebar maksimal 760 px, grid dengan `minmax(0, 1fr)`, pembungkusan teks panjang, serta tabel di wrapper overflow dengan batas tinggi 380 px. Ini verifikasi source, bukan klaim bahwa rendering browser/perangkat nyata sudah diuji.

History tetap menyimpan maksimal 20 hasil. Batas per fase adalah 80 transfer terukur, 1 warm-up, dan 16 titik timeline; total JSON maksimal 2.000.000 karakter. Uji 20 hasil dengan 63 download dan 79 upload per hasil tetap muat. JSON hasil tidak menyimpan URL request, payload, atau IP klien. Riwayat v1/v2 tetap dapat dibaca dengan label metode asalnya.

## Endpoint yang tersedia

| Metode/path | Perilaku |
| --- | --- |
| `GET /api/ping` | Respons ringan, timestamp aktual, no-store. |
| `POST /api/upload` | Biner maksimal 4.000.000 byte; hitung byte aktual; ACK dan durasi baca handler; payload dibuang. |
| `GET /api/info` | Informasi server yang tersedia, platform/region tervalidasi, IP jika tersedia, ISP null bila tidak tersedia. |
| `GET /assets/payloads/1mb.bin` | Static payload 1.000.000 byte. |
| `GET /assets/payloads/5mb.bin` | Static payload 5.000.000 byte. |
| `GET /assets/payloads/10mb.bin` | Static payload 10.000.000 byte. |

Batas dan status error tetap diuji: 400, 403, 405, 408, 413, 415, dan 429. File tidak ditemukan menghasilkan 404; tidak ada catch-all rewrite API menjadi HTML.

## Verifikasi yang masih memerlukan deployment/perangkat

| Pemeriksaan | Status dan langkah berikutnya |
| --- | --- |
| Browser suite Playwright | Script diperbarui dan sintaks lulus; belum dijalankan. Browser lokal tidak tersedia dan upaya unduh sebelumnya ditolak HTTP 403. |
| UI 1.1.0 pada domain pengguna | Belum terpasang. Deploy source baru, lalu verifikasi About 1.1.0, GO, hasil, diagnostics, copy, dan cancel. |
| Safari/iOS, Chrome Android, tablet/desktop | Responsiveness disiapkan dan source diperiksa; rendering serta compatibility perangkat nyata belum diklaim. |
| Console/network browser versi baru | Perlu diperiksa setelah deployment; tes Node tidak menggantikan console browser. |
| Cold start, routing CDN, buffering Functions, Firewall | Perlu observasi pada Vercel aktual. Region Function tidak memastikan region CDN download. |
| Ookla vs KLERO 1.1.0 | Belum ada hasil baru. Jalankan bergantian pada browser/koneksi yang sama, pertahankan kondisi, dan ambil beberapa pengulangan terpisah. |

Tidak ada browser suite yang dihitung sebagai tes lulus dalam angka 118. Tidak ada hasil localhost yang diklaim sebagai speedtest ISP atau tolok ukur akurasi absolut.

## Keterbatasan yang tetap berlaku

Pengukuran masih berupa throughput aplikasi HTTP ke endpoint KLERO. Paralelisme mengatasi penantian berurutan, tetapi tidak menjadikan endpoint CDN/Functions sama dengan jaringan server Ookla. Overhead, buffering, RTT, jalur, proxy/VPN, perangkat, dan kondisi jaringan tetap dapat memengaruhi hasil. Delapan Fetch juga tidak berarti delapan koneksi TCP independen.

Budget data dapat membuat tes pada koneksi sangat cepat selesai lebih awal; catatan durasi pendek dan alasan berhenti tersedia. Upload diperbarui saat ACK, dan download encoded setelah ukuran diketahui. Kegagalan tidak diperlakukan sebagai packet loss.

Rate limiter memory hanya berlaku per instance. Ia tidak menjadi pembatas bandwidth global bagi static assets. Operasi publik tetap perlu pengaturan Firewall dan pemantauan biaya/kuota Vercel. Implementasi MVP tidak menambah database atau layanan eksternal untuk tujuan tersebut.

## Deployment dan pemeriksaan setelah pembaruan

1. Ekstrak paket 1.1.0. Gunakan direktori yang memuat `package.json`, `vercel.json`, `api/`, dan `public/` sebagai root proyek. Ganti source proyek Vercel yang sudah ada, termasuk modul baru `transfer-pool.js`.
2. Gunakan Node **24.x**, framework **Other**, build command **`npm run build`**, dan output directory **`public`**. Ketiga payload biner disertakan.
3. Pertahankan `NODEJS_HELPERS=0` agar Function upload membaca stream mentah. `vercel.json` sudah berisi pengaturan tersebut, Function maxDuration 30 detik, cancellation, header cache/security, dan region `sin1`.
4. Push ke repository/branch yang terhubung ke Vercel, atau dari proyek lokal yang sudah terhubung jalankan `npx vercel --prod`. Login dan akses akun Vercel dilakukan dari lingkungan pengguna.
5. Setelah deployment Ready, muat ulang domain dan pastikan About menampilkan **KLERO / 1.1.0**. Redeploy commit lama tidak menerbitkan perubahan ini.
6. Uji endpoint, satu sesi GO lengkap, Rincian transfer, salin hasil/JSON, history/reload, kemudian cancellation saat ada request aktif. Pastikan seluruh request tes berhenti dan tidak ada hasil lengkap dari sesi dibatalkan.
7. Bandingkan ulang dengan Ookla secara bergantian. Catat byte, durasi fase, concurrency, alasan berhenti, serta hasil tiap layanan. Pertimbangkan penggunaan data maksimal 512 MB payload per sesi KLERO.

Panduan lengkap, struktur 44 berkas, metode, contoh perintah lokal, dan rujukan dokumentasi primer tersedia dalam `README.md` pada paket.
