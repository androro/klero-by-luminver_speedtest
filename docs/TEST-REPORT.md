# Lumin Speedtest — Laporan Implementasi dan Pengujian

Tanggal: **14 Desember 2026**. Versi aplikasi: **1.0.1**. Runtime pengujian: **Node.js v24.24.0** pada Linux.

## Status

**Perbaikan kompresi selesai, build lokal lulus, dan 82 dari 82 tes otomatis lulus.** Endpoint dan engine telah menjalankan transfer HTTP nyata, termasuk gzip/Brotli, pada server lokal. Error versi lama berhasil direproduksi melalui browser pada domain pengguna. **Revisi 1.0.1 belum diterbitkan ke domain tersebut**, sehingga pengujian sukses UI produksi dengan source perbaikan masih perlu dilakukan setelah redeploy. Laporan ini membedakan tes otomatis lokal, observasi deployment lama, dan validasi produksi yang masih tersisa.

## Audit awal dan keputusan arsitektur

- Workspace tidak berisi aplikasi/repository Git sebelumnya. Tidak ada konfigurasi pengguna yang dihapus.
- Frontend menggunakan HTML5, CSS3, ES Modules, Canvas, SVG, Performance API, Fetch, AbortController, serta LocalStorage.
- Tiga root API memakai standalone Node Functions dan seluruh static assets berada di `public/`.
- Tidak ada database, frontend framework, package runtime, remote font, library CDN, atau layanan geolookup.
- Payload download aktual berukuran tepat 1.000.000, 5.000.000, dan 10.000.000 byte.
- Upload dibatasi 4.000.000 byte/request, di bawah batas default request Vercel Functions. Payload download besar tidak melalui Functions.
- `NODEJS_HELPERS=0` mempertahankan raw Node stream; `supportsCancellation=true` mengaktifkan penghentian Functions saat client disconnect.

## Fitur yang diimplementasikan

| Area | Implementasi |
| --- | --- |
| Antarmuka | Header/navigation, indikator status perangkat, gauge SVG, GO/Cancel, empat metrik, grafik Canvas, informasi koneksi, summary, history, About. |
| Ping | 1 warm-up dibuang, 9 sampel RTT HTTP, median. |
| Jitter | Rata-rata selisih absolut RTT berurutan; tidak disebut sebagai packet jitter. |
| Download | File random statis 1/5/10 MB, stream, gzip/Brotli, encoded body size via Resource Timing/Content-Length, fallback throughput aplikasi berlabel, budget decoded, validasi ukuran. |
| Upload | Payload acak dari browser, POST biner, hitungan byte server, validasi ACK, update hanya setelah konfirmasi. |
| Controller | Semua fase, satu sesi aktif, cancel, error, timeout, coba lagi, cleanup. |
| Visualisasi | Gauge easing hanya pada arc; Canvas dari observasi aktual dengan sumbu adaptif dan maksimal 360 titik. |
| Riwayat | Maksimal 20 hasil lengkap; metadata basis byte dan sumber ukuran tersimpan, riwayat lama tetap terbaca, copy/hapus, IP tidak disimpan. |
| Keamanan | Payload limit, tipe/encoding/origin validation, no-store, CSP, rate limiting memory terbatas, tidak menyimpan body upload. |
| Development | Server HTTP lokal dependency-free, generator payload, build validator, tes otomatis dan suite browser opsional. |

## Perintah validasi yang dijalankan

```bash
npm run build
npm test
node --check tests/browser.mjs
```

Ringkasan output tes final:

```text
tests       82
pass        82
fail         0
cancelled    0
skipped      0
todo         0
```

Build memverifikasi direktori output, payload statis, serta sintaks source API/helper/frontend/script. Peringatan npm tentang pengaturan proxy milik lingkungan eksekusi tidak memengaruhi build atau hasil tes dan bukan dependency/config aplikasi.

## Matriks hasil otomatis

| Suite | Jumlah | Hasil | Bukti utama |
| --- | ---: | --- | --- |
| `api.test.mjs` | 19 | Lulus | HTTP aktual, status/header, payload statis, upload sampai 4 MB, chunked upload, 413, validasi, timeout, cancellation dan rate limiting. |
| `math-and-history.test.mjs` | 14 | Lulus | Rumus Mbps, median, jitter, warm-up, timer/signal cleanup, cache busting, history/privacy. |
| `engine.test.mjs` | 12 | Lulus | Timing penuh, agregasi byte/durasi, streaming/fallback, respons invalid, mismatch ACK, abort dan timeout. |
| `controller.test.mjs` | 8 | Lulus | Urutan fase, busy guard, cancellation, rerun, kegagalan upload/info, deadline sesi, cancel saat finalisasi. |
| `live-http.test.mjs` | 3 | Lulus | Controller lengkap menggunakan native Fetch/Streams melalui HTTP, pembatalan mid-stream, timeout HTTP. |
| `compression.test.mjs` | 14 | Lulus | Encoded/decoded bytes, metadata timing terlambat, satu basis per fase, batas payload, validasi panjang, cache lokal/CDN, observer dan abort cleanup. |
| `compressed-http.test.mjs` | 5 | Lulus | Native Fetch gzip/Brotli melalui HTTP, encoded size lebih besar, chunked fallback, pembatalan socket dan timer. |
| `compression-results.test.mjs` | 7 | Lulus | Riwayat metadata, fallback salinan, validasi, kompatibilitas v1, progres controller dan pembatalan terkompresi. |
| **Total** | **82** | **Lulus** | Tidak ada tes gagal atau dilewati dalam suite Node. |

Fixture deterministik digunakan untuk menguji rumus dan kondisi error yang terkontrol. Fixture tidak dimuat oleh frontend dan tidak dipakai untuk menampilkan hasil. Suite HTTP memakai socket/request/transfer nyata.

### Bukti transfer menyeluruh

Tes native Fetch menjalankan endpoint dan controller pada server HTTP yang sama:

1. Meminta info server.
2. Melakukan warm-up dan **3 sampel ping** untuk profil integrasi yang dipersingkat. Profil UI tetap **9 sampel**.
3. Menjalankan ketiga payload bertahap dan memverifikasi total **16.000.000 byte download**.
4. Mengirim total **1.250.000 byte upload**, cocok dengan penghitung byte independen pada server.
5. Memverifikasi median, jitter, jumlah interval waktu, dan perhitungan throughput secara independen.
6. Memeriksa query unik dan penolakan `start()` kedua ketika sesi masih aktif.

Angka throughput loopback tidak dipresentasikan sebagai kapasitas ISP. Fokus tes ini adalah bukti transfer dan perhitungan aktual, bukan kalibrasi koneksi internet.

### Bukti pembatalan dan cleanup

- Upload HTTP yang dibatalkan menutup request pada server dan menghapus listener pembacaan body.
- Download pada server HTTP lambat dibatalkan ketika byte pertama diterima. Stream, koneksi, dan timer server ditutup sebelum file lengkap; tidak ada upload atau request berikutnya.
- Deadline download 70 ms pada fixture HTTP lambat menghasilkan `TIMEOUT`, phase `error`, dan failed phase `download`; tidak ada completion/upload.
- Unit tests memeriksa abort saat menunggu header, abort saat `reader.read()`, pelepasan lock reader, disposal timer scope, serta cleanup listener inter-sample delay.
- Sesi gagal/dibatalkan tidak memancarkan event `complete`; LocalStorage hanya diisi pada completion yang valid.
- Pembatalan download gzip nyata menutup socket dan timer pengirim sebelum payload selesai; tidak ada request atau titik kecepatan tambahan.
- Pembatalan selama menunggu Resource Timing menghapus deadline, listener abort, dan observer. Penantian metadata dibatasi dan tidak masuk durasi throughput.

### Bukti penanganan kompresi

Lima tes tambahan menggunakan socket HTTP, native Fetch, native dekompresi gzip/Brotli, dan `performance.now()` yang nyata. Hanya ketersediaan Resource Timing dinonaktifkan pada suite ini untuk memilih cabang Content-Length/fallback secara deterministik. Suite metadata terpisah menggunakan fixture observer untuk kondisi browser yang tidak dapat dipicu secara andal oleh server lokal.

- Gzip dan Brotli mengirim body encoded dengan Content-Length; frontend memvalidasi 1.000.000 decoded bytes lalu menghitung Mbps dari encoded bytes dan durasi aktual.
- File acak dapat bertambah sedikit setelah gzip; engine menerima ukuran encoded tersebut tanpa clamp atau membuangnya sebagai payload invalid.
- Respons Brotli chunked tanpa metadata ukuran menyebabkan seluruh fase memakai decoded bytes. Request terdahulu dihitung ulang dengan basis yang sama dan grafik diberi sinyal reset.
- Resource Timing untuk URL yang tepat mengalahkan Content-Length; entry terlambat tetap tertangkap dan waktu tunggunya tidak membesarkan denominator.
- Header panjang yang invalid, entry dengan decoded size yang tidak cocok, transfer terpotong, dan payload berlebih diuji. Error integritas tidak disembunyikan.
- Cache lokal browser ditolak ketika dibuktikan metadata timing; header cache HIT dari CDN dengan transfer jaringan tetap diterima.

### Bukti validasi endpoint

- `/api/ping` dan `/api/info`: 200 dengan no-store, format benar, informasi lokal tidak direkayasa.
- Upload tepat 4.000.000 byte: diterima.
- Ukuran berlebih melalui `Content-Length` maupun actual chunk count: 413.
- Body kosong/length invalid: 400.
- Cross-origin: 403.
- Metode salah: 405 beserta `Allow`.
- Timeout server: 408.
- Content type atau encoding yang tidak didukung: 415.
- Request beruntun melampaui limiter: 429 beserta `Retry-After`.
- API/file yang hilang: 404, tidak berubah menjadi halaman HTML.

### Pemeriksaan struktur frontend

Parser HTML dan pemeriksaan import menemukan:

- **63 ID** tanpa duplikasi.
- Tidak ada anchor yang kehilangan target.
- Tidak ada aset lokal atau ES Module import yang hilang.
- Sepuluh modul frontend tersedia, termasuk helper Resource Timing; seluruh ID statis yang diakses app tersedia pada HTML.
- Tidak ada aset frontend dari origin eksternal.
- Ukuran file biner sesuai spesifikasi decimal MB.
- Source gauge, Canvas, dan script browser lolos pemeriksaan sintaks.

Pemeriksaan struktur ini **bukan** bukti bahwa layout telah dirender dengan benar pada semua viewport.

## Temuan yang diperbaiki

### Penghentian download terkompresi pada deployment pengguna

GO dijalankan melalui browser pada https://lumin-speedtest.vercel.app/. Versi yang sedang terpasang menyelesaikan ping/jitter lalu menampilkan error yang dilaporkan pengguna: `Payload dikompresi oleh server. Pengukuran dihentikan agar jumlah byte tidak menyesatkan.` Temuan ini membuktikan kegagalan versi lama di deployment tersebut; bukan hasil pengujian sukses revisi 1.0.1.

Penyebab langsung adalah guard `Content-Encoding !== identity` pada engine 1.0.0. Revisi memisahkan ukuran body terkompresi dan ukuran payload setelah dekompresi. Integritas file tetap diperiksa; kecepatan terkompresi baru diperbarui setelah ukuran encoded tersedia. Bila metadata tidak tersedia, seluruh hasil download diberi label throughput aplikasi. Tidak ada upaya memalsukan Content-Encoding atau memaksa header Accept-Encoding dari browser.

Audit awal perbaikan membandingkan seluruh 36 file paket 1.0.0 dengan source workspace dan tidak menemukan perbedaan. API dan static payload yang sudah berfungsi dipertahankan. Helper Resource Timing serta tiga berkas tes kompresi ditambahkan; tidak ada dependency runtime baru.

### Temuan sebelumnya yang tetap tercakup

Validasi public IPv6 semula perlu menangani bentuk alamat dengan leading zero, misalnya alamat dokumentasi yang ditulis dalam bentuk expanded. Normalisasi alamat ditambahkan sebelum filtering. Tes regresi memastikan alamat privat/dokumentasi tidak ditampilkan sebagai public IP.

Nilai metrik yang panjang mendapat ukuran font lebih kecil dan wrapping unit untuk mengurangi risiko overflow. Perubahan ini telah diperiksa pada source; rendering tetap masuk daftar browser verification.

## Verifikasi yang belum dapat dijalankan

| Pemeriksaan | Status dan sebab |
| --- | --- |
| Chromium E2E, console dan browser network errors | Belum terverifikasi. Lingkungan menyediakan wrapper Chromium tanpa executable; unduhan binary Playwright mendapat HTTP 403. |
| UI melalui browser cloud | Error kompresi versi lama berhasil direproduksi pada domain pengguna. Versi 1.0.1 lokal belum bisa diakses oleh browser cloud, sehingga alur sukses UI perbaikan belum diklaim. |
| Layout responsif 320–1440 px dan visual gauge/Canvas | CSS dan struktur tersedia, tetapi belum terverifikasi melalui rendering browser aktual. |
| Clipboard browser, reload LocalStorage nyata, interaksi pointer/keyboard | Implementasi tersedia, metode/history diuji di Node; integrasi browser menunggu suite opsional. |
| Safari/iOS dan Chrome Android perangkat nyata | Belum diuji. |
| Deployment revisi 1.0.1, edge cache, cold start dan bandwidth internet | Source sudah diperbaiki; belum diterbitkan ke akun Vercel pengguna. Deployment lama dapat dibuka dan error diverifikasi, tetapi revisi perlu redeploy sebelum validasi sukses produksi. |

Suite **`tests/browser.mjs`** disertakan agar verifikasi tersebut dapat dijalankan pada lingkungan dengan Chromium. Skenarionya mencakup viewport, transfer real melalui UI, console/network pada alur sukses, clipboard, history reload, cancel tanpa hasil parsial, error HTTP yang terlihat, dan hapus history. Script ini tidak dihitung sebagai tes lulus pada laporan saat ini.

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
npm run test:browser
```

## Batasan produk yang telah didokumentasikan

- Metrik adalah HTTP application-layer measurement; tidak mengklaim ICMP, packet loss, packet jitter, atau akurasi absolut.
- Transfer berurutan dapat tidak memenuhi seluruh kapasitas koneksi sangat cepat seperti layanan multikoneksi.
- Download CDN dan upload/ping Functions dapat berbeda lokasi/jalur; server tidak dipilih otomatis berdasarkan lokasi pengguna.
- Durasi pendek karena budget data diberi catatan; total budget payload default sekitar 96 MB download + 32 MB upload.
- Upload hanya memberi observasi baru setelah byte request diakui server.
- Download terkompresi memberi titik kecepatan setelah file selesai. Tanpa metadata encoded, label throughput aplikasi menandai bahwa byte hasil dekompresi digunakan untuk seluruh fase.
- Rate limiter memory bersifat per instance dan tidak melindungi file statis secara global. Deploy publik perlu pengaturan firewall/kuota sesuai kebutuhan.
- Public IP/ISP hanya ditampilkan jika benar-benar tersedia. ISP pada MVP ini adalah `null`.
- Browser tanpa Web Locks hanya mendapat jaminan sesi tunggal dalam tab/controller yang sama.

## Langkah deployment

Root project harus berisi `package.json`, `vercel.json`, `api/`, dan `public/`. Di Vercel gunakan framework **Other**, Node **24.x**, build **`npm run build`**, dan output **`public`**. Pastikan `NODEJS_HELPERS=0` tidak ditimpa konfigurasi lain, serta file payload ikut di-commit. Jalankan validasi pada Preview, kemudian produksi setelah endpoint dan browser suite diperiksa. Panduan lengkap, metode, endpoint, keamanan, serta rujukan resmi tersedia dalam README.
