# Lumin Speedtest

Versi **1.0.1** — perbaikan pengukuran download ketika CDN mengirim respons terkompresi.

Speedtest HTTP yang ringan, transparan, dan dapat dijalankan dengan **HTML, CSS, Vanilla JavaScript ES Modules, serta Vercel Functions**. Tidak menggunakan framework frontend, database, CDN JavaScript, font eksternal, atau dependency runtime.

Semua angka berasal dari request dan transfer aktual. State awal menampilkan `—`; tidak ada angka contoh yang dipakai sebagai hasil, animasi throughput palsu, metrik packet loss, atau estimasi ISP yang dikarang.

## Mulai lokal

Gunakan **Node.js 24.x**. Tidak perlu `npm install` untuk menjalankan aplikasi atau tes unit/integrasi karena tidak ada dependency.

```bash
cd lumin-speedtest
npm run dev
```

Buka **http://127.0.0.1:3000** dan tekan **GO**. `npm start` menjalankan server development yang sama. Port dapat diubah dengan `PORT=3001 npm run dev`; host default `127.0.0.1`, dapat diubah melalui `HOST` untuk pengujian LAN yang disengaja. Akses LAN tanpa HTTPS dapat membatasi clipboard atau fitur secure-context browser.

Jangan membuka `public/index.html` melalui `file://`, dan jangan hanya memakai static file server untuk menjalankan seluruh speedtest: ketiga API harus tersedia pada origin yang sama. Server Node permanen hanya diperlukan untuk development lokal. Deployment Vercel menggunakan Functions sesuai request.

**Tes localhost mengukur koneksi ke server development. Angkanya bukan kecepatan internet atau kapasitas ISP.** Aplikasi memberi label konteks lokal pada server, hasil salinan, dan riwayat.

## Fitur

- Desain gelap orisinal dengan aksen eucalyptus/mint, biru, dan ungu; logo SVG mandiri.
- Gauge SVG besar dengan skala adaptif. Angka mengikuti hasil aktual; hanya arc yang menggunakan easing.
- Canvas throughput terhadap waktu, warna terpisah untuk download/upload, maksimal 360 titik, DPR maksimal 2, serta render berdasarkan perubahan data/ukuran.
- Ping median, jitter HTTP, download streaming, upload dengan jumlah byte yang dikonfirmasi server.
- Respons download terkompresi didukung dengan pencatatan byte body HTTP dan byte hasil dekompresi secara terpisah; fallback throughput aplikasi diberi label di UI, riwayat, dan salinan.
- Start, Cancel, Test Again, timeout, error yang terlihat, dan cleanup request/stream/timer.
- Satu sesi per controller/tab. Browser dengan Web Locks juga mencegah tab lain pada origin yang sama memulai tes bersamaan.
- Riwayat maksimal 20 hasil dalam LocalStorage, salin hasil, dan hapus riwayat.
- Informasi server aktual; public IP hanya ketika tersedia dari Vercel, ISP ditampilkan tidak tersedia jika tidak ada data.
- Dukungan `prefers-reduced-motion`, fokus keyboard, skip link, label aksesibilitas, dan status pengujian.
- Tab yang menjadi tidak aktif membatalkan tes agar throttling/suspend browser tidak menghasilkan hasil menyesatkan.

## Audit proyek

Workspace awal tidak memiliki source aplikasi, `package.json`, `vercel.json`, repository Git, atau instruksi `AGENTS.md` yang berlaku. Pencarian berkas bernama Lumin Speedtest/Speedtest juga tidak menemukan proyek sebelumnya. Proyek baru dibangun tanpa menghapus atau mengubah proyek lain.

Struktur dasar permintaan dipertahankan. Tambahan `lib/`, `scripts/`, dan `tests/` memisahkan helper API, server development/generator payload, dan pengujian. Helper tidak ditempatkan di dalam `api/` agar tidak diterbitkan sebagai endpoint tambahan.

### Audit perbaikan 1.0.1

Error `Payload dikompresi oleh server. Pengukuran dihentikan agar jumlah byte tidak menyesatkan.` berhasil direproduksi pada deployment pengguna, https://lumin-speedtest.vercel.app/. Source versi 1.0.0 menolak setiap `Content-Encoding` selain `identity` sebelum membaca body download. Revisi ini mempertahankan API, payload, dan desain yang sudah ada; penanganan ukuran terkompresi ditambahkan pada engine, visualisasi, serta penyimpanan hasil. Paket perbaikan perlu dideploy ulang agar perubahan berlaku pada domain tersebut.

## Struktur akhir

```text
lumin-speedtest/
  api/
    ping.js
    upload.js
    info.js
  lib/
    server.js
  public/
    index.html
    assets/
      logo.svg
      favicon.svg
      payloads/
        1mb.bin
        5mb.bin
        10mb.bin
    css/
      main.css
      components.css
      responsive.css
    js/
      app.js
      speedtest.js
      ping.js
      download.js
      resource-timing.js
      upload.js
      graph.js
      gauge.js
      results.js
      utils.js
  scripts/
    dev.mjs
    build.mjs
    generate-payloads.mjs
  tests/
    api.test.mjs
    math-and-history.test.mjs
    engine.test.mjs
    controller.test.mjs
    live-http.test.mjs
    compression.test.mjs
    compressed-http.test.mjs
    compression-results.test.mjs
    browser.mjs
  docs/
    TEST-REPORT.md
  package.json
  vercel.json
  .gitignore
  README.md
```

### Pembagian tanggung jawab

| Modul | Tanggung jawab |
| --- | --- |
| `app.js` | Event UI, kondisi online, penggabungan metrik/gauge/grafik/riwayat, pembatalan saat halaman tidak aktif. |
| `speedtest.js` | Controller satu sesi, urutan fase, timeout sesi, event hasil, kegagalan, dan cleanup. |
| `ping.js` | Warm-up dan sampel RTT HTTP berurutan. |
| `download.js` | Payload bertahap, stream, validasi file, pemisahan encoded/decoded bytes dan basis throughput yang konsisten. |
| `resource-timing.js` | Mengambil metadata satu URL transfer secara terbatas, menunggu pelaporan timing secara abortable, dan membersihkan observer. |
| `upload.js` | Pool payload acak, request adaptif, validasi acknowledgment, throughput upload. |
| `utils.js` | Rumus, median, jitter, scope AbortController, cache busting, format output. |
| `gauge.js` / `graph.js` | Visualisasi dari observasi terukur; tidak menciptakan data. |
| `results.js` | Validasi, riwayat terbatas, penanganan storage error, salin hasil. |
| `lib/server.js` | Header keamanan/cache, validasi, pembacaan upload, rate limiter, informasi IP yang diizinkan. |

## Endpoint

Semua API menggunakan URL relatif dari origin aplikasi. Tidak ada CORS terbuka. API mengirim `Cache-Control: no-store, no-cache, max-age=0, must-revalidate, no-transform`, beserta header cache CDN yang sesuai.

| Metode dan path | Respons / fungsi |
| --- | --- |
| `GET /api/ping` | HTTP 200, `{ "status": "ok", "timestamp": <epoch_ms_aktual> }`. |
| `POST /api/upload` | Menerima `application/octet-stream`, menghitung byte, HTTP 200 dengan `{ "status": "ok", "receivedBytes": <byte_aktual> }`. |
| `GET /api/info` | Platform, nama server, region yang tersedia, public IP jika terdeteksi, ISP atau `null`, batas upload. |
| `GET /assets/payloads/1mb.bin` | Tepat 1.000.000 byte biner statis. |
| `GET /assets/payloads/5mb.bin` | Tepat 5.000.000 byte biner statis. |
| `GET /assets/payloads/10mb.bin` | Tepat 10.000.000 byte biner statis. |

**MB di proyek ini selalu desimal: 1 MB = 1.000.000 byte.** Payload bukan teks berulang atau zero-filled. Generator menggunakan `node:crypto` agar file tidak mudah dikompresi. File aktual sudah disertakan; `npm run build`/`npm run dev` membuat file yang hilang secara idempoten. `npm run generate:payloads` tersedia terpisah.

Upload maksimal **4.000.000 byte per request**. Batas ini sengaja lebih kecil daripada batas default Vercel Functions 4,5 MB; proyek tidak memerlukan opt-in batas request besar atau memory berbayar tertentu. Download besar berasal dari static assets, bukan Functions.

Status error API: `400` payload kosong/invalid, `403` origin ditolak, `405` metode tidak didukung, `408` timeout upload, `413` payload terlalu besar, `415` content type/encoding tidak didukung, `429` rate limit, dan `500` kesalahan internal yang tidak membeberkan detail rahasia. Rate-limit response menyertakan `Retry-After`. Route yang tidak ada menghasilkan `404`, bukan fallback HTML.

`/api/info` di lokal mengembalikan `platform: "local"`, region/IP/ISP `null`, dan nama server development. Di Vercel, `VERCEL_REGION` dibaca hanya jika cocok pola kode region, dan alamat publik dibaca hanya dari header IP yang dipasang Vercel. Aplikasi tidak melakukan geo-IP lookup pihak ketiga, tidak mengarang lokasi, serta tidak mengembalikan daftar environment variables. Region Functions bukan jaminan lokasi edge CDN yang melayani download.

## Metode pengukuran

### Controller

Urutan: **Initialize → Ping → Jitter → Download → Upload → Finalizing → Completed**. Cabang berhenti adalah `cancelled` dan `error`. Tidak ada hasil lengkap atau riwayat baru dari sesi yang berhenti pada salah satu cabang tersebut. Pengukuran yang sudah sempat tampil diberi keterangan sesi tidak lengkap.

Initialize memperoleh informasi koneksi dan menyiapkan payload upload. Kegagalan info bersifat nonfatal dengan catatan yang terlihat; kegagalan salah satu metrik inti menghentikan tes. Tidak ada retry diam-diam yang bisa menyembunyikan kegagalan atau mengubah metode.

### Ping

1. GET `/api/ping` dengan `cache: "no-store"` dan query unik.
2. Waktu mulai ditangkap melalui `performance.now()` tepat sebelum `fetch`.
3. Waktu selesai setelah seluruh respons HTTP kecil dibaca.
4. Request pertama adalah warm-up, dikeluarkan dari perhitungan.
5. Ambil **9 sampel** berikutnya, berjarak **120 ms** antarsampel/request.
6. Ping utama adalah **median** sembilan sampel tersebut. Median berjalan hanya ditampilkan sebagai pembacaan sementara saat tahap berlangsung.

Ini adalah RTT HTTP ke endpoint Functions, mencakup overhead browser, jaringan, server, serta kemungkinan cold start yang tersisa. Bukan ping ICMP. Warm-up mengurangi sebagian pengaruh awal, tetapi tidak menjamin seluruh cold start hilang pada sistem terdistribusi.

### Jitter

Untuk sampel RTT dalam urutan akuisisi `r[0] ... r[n-1]`:

```text
Jitter HTTP = sum(abs(r[i] - r[i-1]), i=1..n-1) / (n-1)
```

Satuan **ms**. Ini adalah **rata-rata selisih absolut RTT HTTP berurutan**, bukan packet-delay variation di lapisan IP. Sampel tidak diurutkan untuk menghitung jitter. Aplikasi tidak menampilkan packet loss atau menganggap request HTTP gagal sebagai paket yang hilang.

### Download

Request dimulai dengan file **1 MB**, dilanjutkan **5 MB** dan **10 MB** jika waktu/kondisi mengizinkan, lalu ukuran besar dapat diulang. Estimasi dari transfer sebelumnya menahan peningkatan ukuran pada koneksi lambat. Transfer tetap berurutan, satu request aktif pada satu waktu.

Waktu dimulai **sebelum `fetch`** dan berhenti segera setelah body selesai dibaca. `Response.body.getReader()` menghitung `chunk.value.byteLength` yang benar-benar tersedia untuk aplikasi. Fetch membuka content encoding secara otomatis; karena itu byte chunk merupakan **byte setelah dekompresi**, bukan selalu ukuran body HTTP yang dikirim server. Byte tidak dikumpulkan menjadi buffer besar pada jalur streaming.

Download harus berstatus berhasil, bertipe `application/octet-stream`, dan memiliki jumlah **decoded bytes** tepat sesuai file 1/5/10 MB. Respons HTML, transfer terpotong, dan kelebihan byte tetap ditolak. Kompresi yang didukung Fetch, termasuk gzip dan Brotli, diterima. Browser tanpa pembacaan stream menggunakan `arrayBuffer()` dalam interval waktu yang sama; keterbatasan pembaruan per file ditampilkan.

Dasar byte download:

| Respons / metadata | Byte untuk throughput | Pembaruan kecepatan |
| --- | --- | --- |
| Tanpa content encoding | Jumlah byte aktual dari stream; sama dengan ukuran body HTTP. | Sekitar setiap 200 ms jika data tiba, ditambah akhir request. |
| Terkompresi dan metadata tersedia | `PerformanceResourceTiming.encodedBodySize` untuk URL request yang tepat; jika tidak tersedia/valid, `Content-Length` yang berupa bilangan bulat positif. | Setelah file selesai, ketika ukuran encoded diketahui. Progres byte hasil dekompresi tetap ditampilkan ketika data dibaca. |
| Terkompresi tanpa kedua metadata tersebut | Seluruh fase download memakai byte setelah dekompresi sebagai **throughput aplikasi**. | Hasil, kartu, grafik, riwayat, dan salinan diberi label yang menjelaskan basis ini. |

`encodedBodySize` adalah ukuran body sebelum dekompresi; bukan total byte di kabel dan tidak mencakup seluruh overhead HTTP/TLS/IP. `transferSize` tidak dipakai sebagai pembilang karena mencakup overhead header. Nilai timing hanya dipakai jika positif, berupa integer aman, dan `decodedBodySize` cocok dengan payload ketika nilai decoded tersedia. Ukuran encoded dapat sedikit lebih besar daripada file asli untuk data acak; ini valid dan bukan kegagalan payload.

Observer Resource Timing dipasang sebelum Fetch untuk satu URL unik. Jika entry belum dilaporkan setelah EOF, engine menunggu maksimal **80 ms** di luar interval throughput. Timer request sudah dihentikan ketika body selesai; penantian metadata tetap mengikuti AbortController sesi. Observer, timer, listener, dan stream dilepas ketika selesai, gagal, atau dibatalkan. Buffer timing global tidak diperbesar atau dikosongkan.

Jika salah satu request memerlukan fallback decoded, seluruh byte request sebelumnya dihitung ulang dengan basis decoded yang sama. Engine tidak menjumlahkan encoded bytes dari sebagian request dengan decoded bytes dari request lain. Grafik download dengan basis sebelumnya dihapus saat pergantian tersebut. Budget **96 MB**, validasi, dan pemilihan file selalu berdasarkan ukuran payload setelah dekompresi sehingga kompresi kuat tidak melewati batas data logis.

Cache dicegah dengan query unik, Fetch `no-store`, header `no-store`/`no-cache`/`no-transform`, dan kontrol cache CDN. Metadata timing yang menunjukkan cache lokal browser menyebabkan pengukuran ditolak; hit pada edge CDN tetap merupakan transfer jaringan ke browser. Payload tidak dipreload dan tidak memakai service worker. Engine tidak mencoba mengatur header browser `Accept-Encoding` atau memalsukan `Content-Encoding` untuk menyembunyikan kompresi.

### Upload

Satu pool payload acak disiapkan menggunakan `crypto.getRandomValues()` **di luar waktu transfer**. Data bukan file pengguna. Potongan pertama maksimal **250.000 byte**; potongan berikutnya menyesuaikan waktu respons, bertumbuh paling banyak 4× per request dan tidak melebihi **4.000.000 byte**. Target ukuran diarahkan ke acknowledgment sekitar 0,8 detik, tanpa mengarang progres.

Server membaca setiap chunk, menambah penghitung byte, dan membuang referensi chunk setelah diproses. Server tidak menyimpan, melakukan parsing isi, mengunggah ke storage, atau memproses payload setelah selesai. Header `Content-Length` divalidasi, tetapi byte aktual tetap dihitung dan dibatasi ketika data datang.

Waktu frontend dimulai sebelum `fetch(POST)` dan berakhir setelah seluruh respons acknowledgment dibaca. Hasil hanya dihitung jika `receivedBytes` sama dengan jumlah byte yang dikirim. Waktu ini mencakup upload, overhead server, dan perjalanan respons kecil kembali ke browser. Vercel dapat melakukan buffering pada gateway/runtime sebelum handler berjalan; karena itu waktu baca stream di server tidak dipakai sebagai ukuran upload pengguna.

**Fetch tidak memberikan callback portabel untuk byte upload yang sudah diterima server.** Gauge/grafik upload hanya berubah setelah tiap request dikonfirmasi. Membaca byte dari sebuah request stream di browser tidak dijadikan bukti byte telah melewati jaringan. Implementasi Blob POST juga menghindari kebutuhan request streaming/`duplex` yang dukungan lintas browser-nya lebih terbatas.

### Rumus dan agregasi

```text
Mbps = (Bytes × 8) / (Seconds × 1.000.000)
     = (Bytes × 8) / (Milliseconds × 1.000)
```

Hasil akhir download/upload memakai **jumlah seluruh byte valid ÷ jumlah durasi request yang diukur**, bukan rata-rata sederhana dari kecepatan tiap request. Download memakai satu basis byte untuk seluruh fase, sesuai tabel di atas. Waktu inisialisasi aplikasi, pembentukan payload, jeda antartahap, penantian pelaporan Resource Timing, dan jeda antarsampel ping tidak dimasukkan ke throughput. Overhead HTTP dan time to first byte di dalam masing-masing request tetap termasuk pada kedua arah.

Contoh aritmetika, bukan hasil yang ditampilkan aplikasi: 10.000.000 byte dalam 2 detik = 40 Mbps.

### Batas waktu dan data

| Komponen | Batas default |
| --- | --- |
| Informasi server | 6 detik/request |
| Ping | 6 detik/request, 1 warm-up + 9 sampel |
| Target download | 12 detik waktu transfer; maksimal 96 MB payload setelah dekompresi atau 24 request |
| Target upload | 10 detik waktu transfer; maksimal 32 MB atau 40 request |
| Timeout transfer frontend | 25 detik per request, termasuk membaca body/ACK |
| Timeout baca upload server | 20 detik sejak handler membaca stream |
| Batas satu sesi | 120 detik |
| Vercel Function maxDuration | 30 detik |

Target durasi adalah **batas lunak**: request yang sudah dimulai diselesaikan sampai berhasil atau timeout. Batas byte selalu membatasi ukuran request berikutnya. Pada koneksi cepat, batas data bisa tercapai jauh sebelum target durasi. Hasil dengan waktu transfer kurang dari **3 detik** diberi catatan karena lebih sensitif terhadap overhead. Maksimum payload logis normal per tes adalah sekitar **128 MB**; byte jaringan dapat berbeda karena content encoding dan overhead header/protokol. UI menjelaskan konsumsi data sebelum GO.

## Riwayat dan privasi

Kunci LocalStorage tetap `lumin-speedtest:history:v1` agar hasil sebelumnya tetap terbaca. Maksimal 20 hasil lengkap, paling baru di atas. Hasil menyimpan waktu, empat metrik, server, sampel RTT, byte/durasi/jumlah request, serta catatan metode. Hasil baru juga menyimpan basis byte, encoded/decoded bytes, content encoding, dan sumber ukuran tiap transfer agar penghitungan dapat diaudit. Riwayat versi awal tetap diberi metode asalnya. **Public IP tidak disimpan di riwayat.** Tidak ada database, akun, telemetry, analytics, atau geolookup pihak ketiga.

Data storage divalidasi, field yang tidak dikenal dibuang, dan semua output teks menggunakan `textContent`. Jika storage tidak tersedia/penuh/rusak, UI memberi tahu pengguna dan hasil yang sedang aktif tetap dapat disalin. Menekan Hapus riwayat menghapus data untuk origin ini. Browser normal tetap mengirim metadata request yang diperlukan kepada hosting; penyedia hosting dapat memiliki log infrastruktur di luar pengelolaan aplikasi.

## Keamanan dan perlindungan penyalahgunaan

- Upload hanya menerima binary octet-stream tanpa kompresi dan maksimal 4 MB; batas diperiksa sebelum dan selama pembacaan.
- Origin serta Fetch Metadata lintas situs ditolak; tidak ada permissive CORS. Ini perlindungan browser, **bukan autentikasi** untuk klien HTTP non-browser.
- Rate limiter memory terbatas per instance: ping 80, info 30, upload 60 request per 60 detik per alamat klien. Kunci di-hash, map dibatasi 10.000 entry, entry kedaluwarsa dibersihkan saat request tanpa interval permanen.
- Timer, listener abort, stream reader, dan koneksi dibersihkan saat selesai/gagal/dibatalkan. Tidak ada `keepalive` atau `sendBeacon` pada pengukuran.
- CSP hanya mengizinkan aset dan koneksi origin sendiri; `nosniff`, frame protection, referrer policy, dan same-origin resource policy disertakan.
- Source tidak memuat secret; hanya field server yang diizinkan yang ditampilkan. Dev server hanya menyajikan `public/` dan menolak traversal/symlink di luar direktori itu.

**Rate limiter memory bukan limit global serverless.** Instance baru/restart dapat memulai bucket baru, dan download statis tidak melewati Functions. Untuk layanan publik dengan trafik nyata, atur rate limiting **Vercel Firewall** pada API dan path payload serta pantau kuota/bandwidth. Tidak ada klaim perlindungan DDoS atau pembatasan bandwidth global dari MVP ini.

## Deployment Vercel

### Melalui Git dan dashboard

1. Ekstrak proyek; folder yang memuat `package.json`, `vercel.json`, `api/`, dan `public/` adalah project root.
2. Push source beserta ketiga file `.bin` ke repository Git Anda, lalu **Add New → Project → Import** di Vercel.
3. Pilih framework **Other**, Node.js **24.x**, Build Command **`npm run build`**, Output Directory **`public`**. Jika repository membungkus proyek di folder lain, set Root Directory ke `lumin-speedtest`.
4. `vercel.json` sudah menyediakan `NODEJS_HELPERS=0`. Pastikan tidak ada pengaturan project yang mengubahnya menjadi nilai lain. Ini flag nonsecret resmi untuk menonaktifkan body helper pada standalone Node Functions dan menjaga raw request stream. Bila dipindahkan ke pengaturan Environment Variables dashboard, terapkan nilai `0` untuk Production dan Preview, lalu redeploy.
5. Deploy, lalu buka URL **HTTPS** deployment. Periksa `/api/ping`, `/api/info`, ketiga payload, dan jalankan GO.

Konfigurasi memakai `framework: null`, output statis `public`, dan root `api/*.js`. Tidak ada catch-all rewrite yang bisa mengubah respons API/file menjadi HTML. `supportsCancellation: true` memungkinkan penghentian Functions ketika klien disconnect. Static payload tidak masuk handler download besar.

### Melalui CLI (opsional)

Dengan Node/npm terpasang dan akses akun Vercel:

```bash
cd lumin-speedtest
npm run build
npm test
npx vercel
# Setelah preview dan endpoint diverifikasi:
npx vercel --prod
```

CLI Vercel dapat memerlukan login, koneksi jaringan, dan pemilihan project. `npx vercel dev` tersedia untuk memeriksa perilaku runtime Vercel lokal; server bawaan `npm run dev` tidak memerlukan login. **Revisi 1.0.1 belum dideploy ke akun Vercel pengguna dari lingkungan pengembangan ini.** Error versi sebelumnya telah direproduksi pada domain pengguna. Validasi alur sukses dengan revisi ini, produksi/edge, dan throttling browser tetap perlu dilakukan setelah deployment.

### Memperbarui deployment yang sudah ada

Ganti source proyek dengan isi paket 1.0.1, termasuk modul baru `public/js/resource-timing.js`, lalu push ke branch yang dipakai Vercel atau jalankan `npx vercel --prod` dari root proyek yang sudah terhubung. Tidak perlu menghapus riwayat atau mengganti domain. Setelah deployment baru berstatus Ready, muat ulang halaman dan pastikan bagian About menampilkan versi 1.0.1 sebelum menjalankan GO. Jangan hanya menekan Redeploy pada source 1.0.0 yang belum diperbarui.

## Pengujian

```bash
npm run build
npm test
```

Suite Node mencakup endpoint HTTP nyata, payload aktual, batas ukuran/status error, timeout, pembatalan, rumus/median/jitter, warm-up, respons invalid/terpotong, gzip/Brotli dengan native Fetch, Resource Timing, fallback byte yang konsisten, callback upload setelah ACK, history/privacy, sesi tunggal, dan controller end-to-end pada server HTTP lokal.

### Suite browser opsional

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
npm run test:browser
```

Dependency ini hanya untuk QA, tidak dibutuhkan deployment atau runtime aplikasi. Dapat memakai browser yang sudah terpasang dengan `CHROMIUM_EXECUTABLE_PATH`; lokasi modul Playwright khusus dapat diberikan lewat `PLAYWRIGHT_MODULE`. Script membuka dev server port sementara, menguji UI tanpa metrik awal, viewport 320–1440 px, alur sukses dengan transfer nyata, formula dari hasil tersimpan, clipboard, reload history, pembatalan, error HTTP yang terlihat, dan hapus riwayat. Laporan ditulis ke `test-results/browser-report.json`.

Lihat **[laporan pengujian](docs/TEST-REPORT.md)** untuk hasil yang benar-benar dijalankan serta keterbatasan lingkungan. Browser suite tidak dianggap lulus hanya karena sintaksnya valid.

### Pemeriksaan manual setelah deployment

1. GO pada desktop dan smartphone: seluruh metrik harus berpindah dari `—` ke hasil terukur.
2. DevTools Network: pastikan query unik, respons tidak berasal dari disk/memory cache, dan Content-Type payload benar. Respons gzip/br harus melanjutkan tes; cocokkan encoded/decoded size dengan detail hasil. Jika metadata ukuran tidak tersedia, label throughput aplikasi harus terlihat.
3. Cancel saat ping, download, dan upload: request aktif harus dibatalkan; tidak ada request tahap berikutnya atau hasil history baru.
4. Coba kembali, putuskan jaringan, atau blokir salah satu endpoint: error harus terlihat, tidak ada hasil lengkap palsu.
5. Gunakan tab kedua: pada browser dengan Web Locks, tes kedua harus ditolak selama tes pertama aktif. Pindah tab saat tes membatalkan sesi untuk menjaga kualitas waktu.
6. Verifikasi hasil tetap ada setelah reload; Copy Result dan Hapus riwayat bekerja.
7. Periksa console, overflow layout, scaling gauge/Canvas, reduced-motion, serta Safari/iOS dan Chrome Android pada perangkat nyata.

## Keterbatasan yang perlu dipahami

- Pengukuran berlangsung pada lapisan aplikasi HTTP, bukan pengukuran packet-level atau kapasitas absolut jalur internet.
- Download CDN dan upload/ping Functions dapat memakai jalur, lokasi, load, dan cold-start berbeda. Konfigurasi default tidak memilih server geografis terdekat secara aktif.
- Transfer berurutan satu koneksi/request aktif mengutamakan kesederhanaan, kompatibilitas, dan konsumsi data terukur; hasil dapat lebih rendah dari layanan yang memakai banyak koneksi paralel.
- Browser/perangkat, Wi-Fi, VPN, proxy, aktivitas lain, overhead HTTP/TLS, buffering, dan timer precision memengaruhi hasil. Tidak ada pengurangan latency dari angka throughput untuk membesarkan angka.
- Fetch upload diperbarui per acknowledgment; pada koneksi lambat angka bisa tidak berubah sampai request selesai. Grafik tidak menginterpolasi byte yang belum dikonfirmasi.
- Untuk download terkompresi, encoded body size diketahui setelah respons selesai sehingga kecepatan diperbarui per file. Jika metadata encoded tidak tersedia, hasil berlabel throughput aplikasi setelah dekompresi tidak dapat dibandingkan langsung dengan ukuran encoded atau total byte jaringan.
- Durasi dibatasi budget data, sehingga koneksi sangat cepat dapat menghasilkan observasi sangat singkat. Koneksi sangat lambat dapat timeout dan akan menampilkan kegagalan yang jelas.
- Riwayat hanya untuk browser/origin ini; tidak tersinkron antarperangkat. Penghapusan data browser menghapus riwayat.
- Browser tanpa Web Locks tetap dilindungi dari sesi ganda di controller/tab yang sama; koordinasi antar-tab tidak dijamin pada browser tersebut.
- Tanpa data lookup tambahan, ISP memang tidak tersedia. Public IP juga bisa tidak tersedia di lingkungan lokal/proxy tertentu.
- Rate limiting per instance tidak menggantikan firewall terdistribusi. Bandwidth Vercel tetap mengikuti paket dan ketentuan akun.

## Rujukan teknis primer

Keputusan implementasi diperiksa terhadap dokumentasi berikut pada 14 Desember 2026:

- [Vercel: batas body Functions](https://vercel.com/docs/errors/function_payload_too_large)
- [Vercel: Node runtime dan request/response](https://vercel.com/docs/functions/runtimes/node-js)
- [Vercel: menonaktifkan Node helpers](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration)
- [Vercel: versi Node yang didukung](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
- [Vercel: cancellation](https://vercel.com/docs/functions/functions-api-reference)
- [Vercel: konfigurasi proyek](https://vercel.com/docs/project-configuration/vercel-json)
- [Vercel: request headers](https://vercel.com/docs/headers/request-headers)
- [Vercel: cache control](https://vercel.com/docs/caching/cache-control-headers)
- [Vercel: kompresi CDN](https://vercel.com/docs/how-vercel-cdn-works/compression)
- [MDN: encodedBodySize](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/encodedBodySize)
- [MDN: decodedBodySize](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/decodedBodySize)
- [MDN: Content-Length](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Length)
- [W3C: Resource Timing](https://w3c.github.io/resource-timing/)
- [MDN: Performance.now](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now)
- [MDN: Fetch, pembacaan respons, dan abort](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch)
- [MDN: readable streams](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams)
- [MDN: Request.cache](https://developer.mozilla.org/en-US/docs/Web/API/Request/cache)
- [MDN: Request.duplex](https://developer.mozilla.org/en-US/docs/Web/API/Request/duplex)
