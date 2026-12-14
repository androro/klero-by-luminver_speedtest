# Lumin Speedtest

Versi **1.2.3** — mode Public IP tanpa token, provider ASN opsional hanya ditampilkan ketika lookup berhasil, dan perbaikan layout mobile. Informasi koneksi tetap otomatis sebelum GO. Engine transfer, profil, kalibrasi, kompresi, dan diagnostik v1.2.0 tetap dipertahankan.

Speedtest HTTP yang ringan, transparan, dan dapat dijalankan dengan **HTML, CSS, Vanilla JavaScript ES Modules, serta Vercel Functions**. Tidak menggunakan framework frontend, database, CDN JavaScript, font eksternal, atau dependency runtime.

Semua angka berasal dari request dan transfer aktual. State awal menampilkan `—`; tidak ada angka contoh yang dipakai sebagai hasil, animasi throughput palsu, metrik packet loss, atau estimasi ISP yang dikarang.

## Public IP tanpa token dan deteksi provider opsional (v1.2.3)

Tanpa `IPINFO_TOKEN`, aplikasi tetap menampilkan Public IP dari header Vercel tepercaya, server pengujian, dan waktu pengujian. Kartu provider disembunyikan ketika lookup belum dikonfigurasi, gagal, atau IP tidak tersedia. Tidak ada request ke IPinfo tanpa token; tidak ada layanan lookup tambahan. IP saja tidak dapat membuktikan nama ISP. Jika ingin mengaktifkan provider ASN, ikuti langkah opsional berikut:

1. Daftar/login di https://ipinfo.io/dashboard/lite dan ambil token IPinfo Lite. Dokumentasi: https://ipinfo.io/developers/lite-api.
2. Di Vercel, buka project Lumin → Settings → Environment Variables. Buat `IPINFO_TOKEN`, isi dengan token asli. Terapkan pada Production (dan Preview jika diperlukan). Jangan masukkan token ke source, HTML, JavaScript frontend, `vercel.json`, atau chat. `.env.example` hanya berisi placeholder.
3. Deploy source v1.2.3 atau redeploy deployment terbaru setelah variabel ditambahkan. Buka situs dan periksa About. Informasi koneksi otomatis meminta GET /api/info ketika halaman dibuka, tanpa menekan GO. Kartu provider hanya muncul jika lookup valid; Public IP dan server tetap independen. Nama organisasi, ASN dan negara muncul bila tersedia. GO membatalkan preview yang masih aktif lalu meminta info terbaru pada Initialize sebelum ping/throughput. Deadline lookup backend 3 detik, timeout request frontend 6 detik; lookup tidak masuk interval throughput.
4. Untuk diagnosis, buka `/api/info` di domain sendiri. `client.lookupStatus` adalah `ok`, `not-configured` (token kosong), `no-public-ip` (IP publik tidak tersedia), atau `unavailable` (API gagal, token invalid, timeout, data tidak valid, atau nama tidak tersedia). `/api/info` tetap HTTP 200 saat lookup gagal; guard HTTP lama tetap berlaku. `client.isp`, `asn`, `country`, `countryCode` dapat null. Tidak ada token atau pesan error upstream pada respons.

Backend mengirim hanya IP publik yang diambil dari header Vercel tepercaya, bukan IP dari query string dan bukan IP server sendiri. Request ke host tetap `https://api.ipinfo.io/lite/<ip>` menggunakan HTTPS dan Authorization Bearer. Redirect dilarang, pembatalan klien dan timeout diteruskan, serta token tidak diletakkan pada URL. Tidak ada retry otomatis atau cache IP. Local development biasa tidak mempercayai forwarded header dan tidak melakukan lookup, bahkan dengan token. Pengujian sukses provider nyata memerlukan deployment Vercel dan token aktif; tes otomatis memakai fixture, bukan API eksternal. Token yang dibatasi alamat/domain perlu konfigurasi sesuai panduan IPinfo untuk backend; tanpa itu lookup dapat gagal.

Data IP oleh [IPinfo](https://ipinfo.io). UI memberitahukan bahwa IP publik dapat dikirim ke IPinfo ketika halaman dibuka, koneksi kembali online, halaman dipulihkan dari cache navigasi, atau GO ditekan, dan bagian About memberi tautan privasi. Lite memberikan organisasi ASN dan lokasi negara menurut IP, bukan jaminan ISP asli/lokasi fisik atau deteksi VPN. Jika WARP aktif, provider dapat berupa operator jaringan WARP.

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
- Download mulai 2 hingga 8 request; upload Standar mulai 4 hingga 12, Performa tinggi hingga 16, Hemat 2 hingga 4. Kalibrasi lambat dapat menurunkan titik awal upload.
- Pemanasan download 1 request; upload 1 hingga 3 request, terpisah dari hasil dan tetap masuk batas data. Rincian dan aktivitas request dapat dibuka dan disalin sebagai JSON.
- Profil Hemat 48 MB, Standar 512 MB (default), dan Performa tinggi 1.280 MB (opt-in), termasuk pemanasan.
- Respons download terkompresi didukung dengan pencatatan byte body HTTP dan byte hasil dekompresi secara terpisah; fallback throughput aplikasi diberi label di UI, riwayat, dan salinan.
- Start, Cancel, Test Again, timeout, error yang terlihat, dan cleanup request/stream/timer.
- Satu sesi per controller/tab. Browser dengan Web Locks juga mencegah tab lain pada origin yang sama memulai tes bersamaan.
- Riwayat maksimal 20 hasil dalam LocalStorage, salin hasil, dan hapus riwayat.
- Informasi server aktual; public IP hanya ketika tersedia dari Vercel, serta deteksi organisasi ASN/negara melalui IPinfo Lite jika `IPINFO_TOKEN` dikonfigurasi.
- Dukungan `prefers-reduced-motion`, fokus keyboard, skip link, label aksesibilitas, dan status pengujian.
- Tab yang menjadi tidak aktif membatalkan tes agar throttling/suspend browser tidak menghasilkan hasil menyesatkan.

## Audit proyek

Workspace awal tidak memiliki source aplikasi, `package.json`, `vercel.json`, repository Git, atau instruksi `AGENTS.md` yang berlaku. Pencarian berkas bernama Lumin Speedtest/Speedtest juga tidak menemukan proyek sebelumnya. Proyek baru dibangun tanpa menghapus atau mengubah proyek lain.

Struktur dasar permintaan dipertahankan. Tambahan `lib/`, `scripts/`, dan `tests/` memisahkan helper API, server development/generator payload, dan pengujian. Helper tidak ditempatkan di dalam `api/` agar tidak diterbitkan sebagai endpoint tambahan.

### Audit perbaikan 1.0.1

Error `Payload dikompresi oleh server. Pengukuran dihentikan agar jumlah byte tidak menyesatkan.` berhasil direproduksi pada deployment pengguna, https://lumin-speedtest.vercel.app/. Source versi 1.0.0 menolak setiap `Content-Encoding` selain `identity` sebelum membaca body download. Revisi ini mempertahankan API, payload, dan desain yang sudah ada; penanganan ukuran terkompresi ditambahkan pada engine, visualisasi, serta penyimpanan hasil. Perbaikan 1.0.1 kemudian dipasang pengguna dan berhasil menyelesaikan pengujian browser. Riwayat error ini dipertahankan untuk menjelaskan alasan pemisahan encoded/decoded bytes.

### Audit perbaikan 1.1.0

Paket 1.0.1 yang tersimpan diperiksa ulang: 40 berkas sama persis dengan baseline sebelum perubahan. Implementasi sebelumnya menunggu setiap request selesai, memakai penjumlahan durasi request, serta memulai upload dengan potongan kecil. Pada dua hasil yang diberikan dalam sesi browser yang sama, Lumin 1.0.1 menghasilkan download 95,15 Mbps dan upload 18,34 Mbps, sedangkan screenshot Ookla menunjukkan 510,56 Mbps dan 518,55 Mbps. Itu observasi awal, bukan benchmark ulang versi ini atau bukti bahwa semua selisih disebabkan satu faktor.

Versi ini mengganti scheduler kedua arah dengan pool paralel bersama, memisahkan pemanasan, mempertahankan pemeriksaan byte/kompresi, dan menambah diagnostik. Tidak ada pengali hasil, angka target dari Ookla, atau pengurangan ping dari waktu transfer. Payload, desain, API dasar, dan data riwayat lama dipertahankan. Region Functions dipatok ke `sin1`, mengikuti konfigurasi deployment yang teramati; region ini dapat diubah dan tidak diwajibkan oleh engine. Versi 1.1.0 kemudian diuji pengguna melalui Vercel; hasil yang diberikan menjadi baseline audit 1.2.0.

### Audit perbaikan 1.2.0

Paket v1.1.0 aktual diekstrak dan diperiksa. Benchmark pengguna: Patungan 4,70/0,90 Mbps, Lumin 293,47/34,86 Mbps, Ookla 516,83/426,27 Mbps (download/upload). Lumin mencapai 8 request paralel, tetapi upload mengakui 48,61 MB dalam 11,16 s pada 27 request (rata-rata 1,80 MB); batas data belum tercapai. Source menunjukkan pool sebelumnya sudah mengisi slot kosong, bukan batch yang menunggu semua request. Namun target ACK 1,5 s dapat mengecilkan payload ketika beberapa request berbagi bandwidth. Revisi ini menjaga ukuran lebih stabil, melakukan pilot paralel sebelum fase terukur, dan mengukur aktivitas aktual. Data belum membuktikan bahwa Vercel adalah satu-satunya bottleneck.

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
      transfer-pool.js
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
    parallel-http.test.mjs
    parallel-upload.test.mjs
    parallel-results.test.mjs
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
| `download.js` | Pemanasan, payload bertahap, stream paralel, validasi file, serta basis encoded/decoded bytes yang konsisten. |
| `transfer-pool.js` | Reservasi byte/request, satu jam fase, adaptasi jumlah request, pembatalan dan penantian cleanup seluruh request. |
| `resource-timing.js` | Mengambil metadata satu URL transfer secara terbatas, menunggu pelaporan timing secara abortable, dan membersihkan observer. |
| `upload.js` | Payload acak, pemanasan upload, potongan adaptif, ACK tervalidasi, dan throughput agregat paralel. |
| `utils.js` | Rumus, median, jitter, scope AbortController, cache busting, format output. |
| `gauge.js` / `graph.js` | Visualisasi dari observasi terukur; tidak menciptakan data. |
| `results.js` | Validasi, riwayat terbatas, penanganan storage error, salin hasil. |
| `lib/server.js` | Header keamanan/cache, validasi, pembacaan upload, rate limiter, informasi IP yang diizinkan. |

## Endpoint

Semua API menggunakan URL relatif dari origin aplikasi. Tidak ada CORS terbuka. API mengirim `Cache-Control: no-store, no-cache, max-age=0, must-revalidate, no-transform`, beserta header cache CDN yang sesuai.

| Metode dan path | Respons / fungsi |
| --- | --- |
| `GET /api/ping` | HTTP 200, `{ "status": "ok", "timestamp": <epoch_ms_aktual> }`. |
| `POST /api/upload` | Menerima `application/octet-stream`, menghitung byte, HTTP 200 dengan `{ "status": "ok", "receivedBytes": <byte_aktual>, "readDurationMs": <durasi_baca_handler> }`. |
| `GET /api/info` | Platform, nama server, region yang tersedia, public IP jika terdeteksi, `client.isp` (nama organisasi ASN), `asn`, `country`, `countryCode`, `lookupStatus`, batas upload. |
| `GET /assets/payloads/1mb.bin` | Tepat 1.000.000 byte biner statis. |
| `GET /assets/payloads/5mb.bin` | Tepat 5.000.000 byte biner statis. |
| `GET /assets/payloads/10mb.bin` | Tepat 10.000.000 byte biner statis. |

**MB di proyek ini selalu desimal: 1 MB = 1.000.000 byte.** Payload bukan teks berulang atau zero-filled. Generator menggunakan `node:crypto` agar file tidak mudah dikompresi. File aktual sudah disertakan; `npm run build`/`npm run dev` membuat file yang hilang secara idempoten. `npm run generate:payloads` tersedia terpisah.

Upload maksimal **4.000.000 byte per request**. Batas ini sengaja lebih kecil daripada batas default Vercel Functions 4,5 MB; proyek tidak memerlukan opt-in batas request besar atau memory berbayar tertentu. Download besar berasal dari static assets, bukan Functions.

Status error API: `400` payload kosong/invalid, `403` origin ditolak, `405` metode tidak didukung, `408` timeout upload, `413` payload terlalu besar, `415` content type/encoding tidak didukung, `429` rate limit, dan `500` kesalahan internal yang tidak membeberkan detail rahasia. Rate-limit response menyertakan `Retry-After`. Route yang tidak ada menghasilkan `404`, bukan fallback HTML.

`/api/info` di lokal mengembalikan `platform: "local"`, region/IP/ISP `null`, dan nama server development. Di Vercel, `VERCEL_REGION` dibaca hanya jika cocok pola kode region, dan alamat publik dibaca hanya dari header IP yang dipasang Vercel. Jika token dikonfigurasi, backend melakukan lookup IP publik melalui IPinfo Lite. Aplikasi tidak mengarang lokasi serta tidak mengembalikan token atau daftar environment variables. Region Functions bukan jaminan lokasi edge CDN yang melayani download.

## Metode pengukuran

### Controller

Urutan: **Initialize → Ping → Jitter → Download → Upload → Finalizing → Completed**. Cabang berhenti adalah `cancelled` dan `error`. Tidak ada hasil lengkap atau riwayat baru dari sesi yang berhenti pada salah satu cabang tersebut. Pengukuran yang sudah sempat tampil diberi keterangan sesi tidak lengkap.

Saat halaman dibuka, preview hanya meminta GET /api/info; tidak menjalankan ping, download, upload atau menyimpan riwayat. Jika offline, status ditampilkan tanpa lookup; ketika online kembali atau halaman dipulihkan dari back/forward cache, preview diperbarui selama tidak ada sesi aktif. Tidak ada polling. Initialize memperbarui informasi koneksi dan menyiapkan payload upload; preview yang masih aktif dibatalkan dan ditunggu penyelesaiannya terlebih dahulu. Kegagalan info bersifat nonfatal dengan catatan yang terlihat; kegagalan salah satu metrik inti menghentikan tes. Tidak ada retry diam-diam yang bisa menyembunyikan kegagalan atau mengubah metode.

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

Pemanasan memakai satu file **1 MB**. Setelah itu engine memakai file **5 MB** dan **10 MB** jika estimasi durasi dan sisa budget memungkinkan; file 1 MB tetap dipakai pada koneksi lambat atau sisa budget kecil. Pemanasan dikeluarkan dari byte dan waktu hasil, tetapi dihitung dalam batas data/request. Bila budget tidak menyisakan satu file terukur, pemanasan dilewati dengan alasan yang dicatat.

Pengukuran dimulai dengan **2 request Fetch paralel**, dapat naik sampai **8**, dan menggunakan scheduler pada bagian agregasi. Byte file direservasi sebelum request dimulai sehingga request bersamaan tidak dapat melewati budget. Browser tanpa streaming yang terdeteksi saat pemanasan dibatasi paling banyak 2 request agar alokasi buffer tetap terbatas.

Waktu setiap request dimulai **sebelum `fetch`** dan berhenti segera setelah body selesai dibaca. Waktu hasil fase dihitung dari peluncuran request terukur pertama sampai body terakhir selesai; waktu request yang saling tumpang tindih tidak dijumlahkan. `Response.body.getReader()` menghitung `chunk.value.byteLength` yang benar-benar tersedia untuk aplikasi. Fetch membuka content encoding secara otomatis; karena itu byte chunk merupakan **byte setelah dekompresi**, bukan selalu ukuran body HTTP yang dikirim server. Byte tidak dikumpulkan menjadi buffer besar pada jalur streaming.

Download harus berstatus berhasil, bertipe `application/octet-stream`, dan memiliki jumlah **decoded bytes** tepat sesuai file 1/5/10 MB. Respons HTML, transfer terpotong, dan kelebihan byte tetap ditolak. Kompresi yang didukung Fetch, termasuk gzip dan Brotli, diterima. Browser tanpa pembacaan stream menggunakan `arrayBuffer()` dalam interval waktu yang sama; keterbatasan pembaruan per file ditampilkan.

Dasar byte download:

| Respons / metadata | Byte untuk throughput | Pembaruan kecepatan |
| --- | --- | --- |
| Tanpa content encoding | Jumlah byte aktual dari stream; sama dengan ukuran body HTTP. | Sekitar setiap 200 ms jika data tiba, serta hasil akhir fase. |
| Terkompresi dan metadata tersedia | `PerformanceResourceTiming.encodedBodySize` untuk URL request yang tepat; jika tidak tersedia/valid, `Content-Length` yang berupa bilangan bulat positif. | Setelah file selesai, ketika ukuran encoded diketahui. Progres byte hasil dekompresi tetap ditampilkan ketika data dibaca. |
| Terkompresi tanpa kedua metadata tersebut | Seluruh fase download memakai byte setelah dekompresi sebagai **throughput aplikasi**. | Hasil, kartu, grafik, riwayat, dan salinan diberi label yang menjelaskan basis ini. |

`encodedBodySize` adalah ukuran body sebelum dekompresi; bukan total byte di kabel dan tidak mencakup seluruh overhead HTTP/TLS/IP. `transferSize` tidak dipakai sebagai pembilang karena mencakup overhead header. Nilai timing hanya dipakai jika positif, berupa integer aman, dan `decodedBodySize` cocok dengan payload ketika nilai decoded tersedia. Ukuran encoded dapat sedikit lebih besar daripada file asli untuk data acak; ini valid dan bukan kegagalan payload.

Observer Resource Timing dipasang sebelum Fetch untuk satu URL unik. Jika entry belum dilaporkan setelah EOF, engine menunggu maksimal **80 ms** untuk metadata. Waktu akhir body request telah dibekukan, sehingga penantian metadata setelah body terakhir tidak memperpanjang hasil. Jika penantian tersebut menunda peluncuran request terukur berikutnya, jeda itu tetap berada di dalam interval fase bersama; tidak dipotong untuk menaikkan angka. Timer request sudah dihentikan ketika body selesai; penantian metadata tetap mengikuti AbortController sesi. Observer, timer, listener, dan stream dilepas ketika selesai, gagal, atau dibatalkan. Buffer timing global tidak diperbesar atau dikosongkan.

Jika salah satu request memerlukan fallback decoded, seluruh byte request sebelumnya dihitung ulang dengan basis decoded yang sama. Engine tidak menjumlahkan encoded bytes dari sebagian request dengan decoded bytes dari request lain. Grafik download dengan basis sebelumnya dihapus saat pergantian tersebut. Budget sesuai profil, termasuk pemanasan, validasi, dan pemilihan file selalu berdasarkan ukuran payload setelah dekompresi sehingga kompresi kuat tidak melewati batas data logis.

Cache dicegah dengan query unik, Fetch `no-store`, header `no-store`/`no-cache`/`no-transform`, dan kontrol cache CDN. Metadata timing yang menunjukkan cache lokal browser menyebabkan pengukuran ditolak; hit pada edge CDN tetap merupakan transfer jaringan ke browser. Payload tidak dipreload dan tidak memakai service worker. Engine tidak mencoba mengatur header browser `Accept-Encoding` atau memalsukan `Content-Encoding` untuk menyembunyikan kompresi.

### Upload

Satu pool payload acak maksimal 4 MB disiapkan menggunakan `crypto.getRandomValues()` **di luar waktu transfer**. Data bukan file pengguna. Satu request pemanasan berukuran hingga 1 MB dijalankan terlebih dahulu. Jika ACK tiba dalam 2 detik, ukuran terukur dimulai pada batas server (maksimum 4 MB). Pada Standar/Performa tinggi, bila budget memungkinkan, dua request pilot berukuran tersebut berjalan paralel. Kedua pilot dituntaskan sebelum pengukuran; semua byte dan waktu pemanasan dikeluarkan dari hasil tetapi tetap masuk budget. Pilot dengan ACK lebih dari 8 s menurunkan ukuran dan titik awal concurrency. Pemanasan awal lebih dari 2 s memilih ukuran menuju ACK sekitar 3 s serta titik awal maksimal 2 request. Profil Hemat melewati pilot tambahan.

Ukuran payload sustained dipertahankan pada ACK normal: dua ACK berturut-turut lebih dari 8 s untuk payload ukuran saat ini dapat memicu penurunan hingga setengahnya; ACK di bawah 2 s dapat menaikkan hingga dua kali ukuran sebelumnya, maksimal batas server. Sisa budget boleh menghasilkan payload lebih kecil. Jika warm-up tidak tersedia, mulai maksimal 250 KB. Pool langsung mengisi slot kosong selama target waktu dan budget mengizinkan, tanpa menunggu semua request satu batch. Ini tidak menjamin semua koneksi transport independen atau jaringan penuh.

Server membaca setiap chunk, menambah penghitung byte, dan membuang referensi chunk setelah diproses. Server tidak menyimpan, melakukan parsing isi, mengunggah ke storage, atau memproses payload setelah selesai. Header `Content-Length` divalidasi, tetapi byte aktual tetap dihitung dan dibatasi ketika data datang.

Waktu frontend dimulai sebelum `fetch(POST)` dan berakhir setelah seluruh respons acknowledgment dibaca. Hasil hanya dihitung jika `receivedBytes` sama dengan jumlah byte yang dikirim. Waktu ini mencakup upload, overhead server, dan perjalanan respons kecil kembali ke browser. Vercel dapat melakukan buffering pada gateway/runtime sebelum handler berjalan. Field opsional `readDurationMs` hanya mengukur interval baca body di handler; ia bukan waktu upload dari browser dan **tidak dipakai** sebagai penyebut throughput atau untuk mengoreksi hasil. Tidak ada koreksi dengan mengurangi ping.

**Fetch tidak memberikan callback portabel untuk byte upload yang sudah diterima server.** Gauge/grafik upload hanya berubah setelah tiap request dikonfirmasi. Membaca byte dari sebuah request stream di browser tidak dijadikan bukti byte telah melewati jaringan. Implementasi Blob POST juga menghindari kebutuhan request streaming/`duplex` yang dukungan lintas browser-nya lebih terbatas.

### Rumus dan agregasi

```text
Mbps = (Bytes × 8) / (Seconds × 1.000.000)
     = (Bytes × 8) / (Milliseconds × 1.000)

phaseDurationMs = akhir body/ACK terukur terakhir − awal peluncuran terukur pertama
```

Hasil menggunakan **jumlah seluruh byte terukur yang valid dibagi satu interval waktu fase bersama**. Download memakai satu basis byte untuk seluruh fase. Upload hanya menghitung byte yang telah dikonfirmasi server. Durasi request dicatat terpisah untuk audit dan dapat berjumlah lebih besar daripada durasi fase karena request berjalan bersamaan. Penjumlahan durasi tersebut tidak menjadi penyebut hasil.

Contoh aritmetika, bukan hasil aplikasi: dua transfer 1 MB yang berlangsung bersamaan selama 1 detik menghasilkan 2 MB / 1 detik = **16 Mbps**. Menjumlahkan durasinya menjadi 2 detik akan keliru menghasilkan 8 Mbps untuk throughput agregat tersebut.

Pembentukan payload awal, ping, pemanasan throughput, dan jeda antarfase tidak masuk waktu throughput. HTTP overhead, time to first byte, penjadwalan request di dalam fase, serta waktu menunggu respons upload tetap masuk. Tidak ada pengurangan latency atau faktor pengali. Setelah target durasi tercapai tidak ada request baru, tetapi semua request yang sudah berjalan diselesaikan dan waktu akhirnya tetap masuk hasil.

**Adaptasi paralel download:** mulai 2 request. Evaluasi terjadi setelah minimal 750 ms dan setidaknya sejumlah request sesuai batas paralel saat itu selesai. Evaluasi pertama dapat mencoba 4 request. Jendela berikutnya dapat menaikkan batas ke 8 bila laju payload selesai meningkat sekurangnya 8%; penurunan lebih dari 20% menurunkan batas satu tingkat dan menghentikan percobaan kenaikan. Bila peningkatan kecil, batas dipertahankan. Request yang sudah aktif tidak diputus hanya karena batas turun. Jika data habis sebelum evaluasi, jumlah paralel tidak dipaksakan naik.

Upload memakai mode sustained: Standar mulai 4 (maksimal 12), Performa tinggi mulai 4 (maksimal 16), Hemat mulai 2 (maksimal 4), dengan awal lebih rendah pada warm-up lambat. Evaluasi minimal 1.000 ms dan minimal setengah jumlah slot (minimal dua ACK). Probe menggandakan batas hingga cap; gain kurang dari 5% menghentikan kenaikan, penurunan lebih dari 20% mengembalikan batas sebelumnya. Probe terakhir juga dievaluasi pada cap.

Algoritme adaptasi adalah heuristik terbatas, bukan jaminan kapasitas sudah jenuh. Yang dihitung adalah request Fetch aktif; HTTP/2 atau HTTP/3 dapat menggabungkannya pada koneksi transport yang sama. Jumlah request bukan jumlah koneksi TCP independen.

Gauge dan grafik memperlihatkan **rata-rata throughput berjalan pada fase**, diperbarui sekitar setiap 200 ms saat ada data terukur baru, serta hasil terakhir. Angka upload hanya berubah setelah ACK. Download terkompresi dengan basis encoded hanya bertambah setelah ukuran body diketahui. Tidak ada animasi Mbps saat pemanasan atau sebelum byte yang sah tersedia.

Bagian **Rincian transfer** menyajikan waktu fase, total durasi request sebagai pembanding audit, alasan berhenti, puncak request aktif, pemanasan, dan tabel per request. Offset awal/akhir relatif terhadap fasenya. Pemanasan mempunyai interval sendiri, bukan offset yang dimasukkan ke fase terukur. Tombol salin diagnostik menghasilkan JSON tervalidasi tanpa URL cache-busting, payload, atau IP klien.

Aktivitas upload langsung menunjukkan request aktif, selesai, byte dijadwalkan dan byte dikonfirmasi; yang dijadwalkan bukan bukti byte terkirim. Rincian hasil menampilkan rata-rata request aktif (integral durasi request / durasi fase), idle (gabungan interval tanpa request), dan rata-rata ukuran payload. Tidak ada pengurangan interval idle/ACK atau pemilihan hanya sampel tertinggi. Kalibrasi memberi kesempatan jalur mencapai keadaan lebih stabil, tetapi hasil utama tetap agregat seluruh fase terukur, bukan estimator steady-state terpisah.

### Batas waktu dan data

| Komponen | Batas default |
| --- | --- |
| Informasi server | 6 detik/request |
| Ping | 6 detik/request, 1 warm-up + 9 sampel |
| Target download | 12 detik fase terukur; maksimal 256 MB payload setelah dekompresi atau 64 request, termasuk pemanasan |
| Target upload | 10 detik fase terukur; maksimal 256 MB atau 80 request, termasuk pemanasan |
| Paralel Standar | Download awal 2, maksimal 8; upload awal 4, maksimal 12 (dapat mulai 2 setelah kalibrasi lambat) |
| Hemat | Target 6 s per arah; download 32 MB / 24 request; upload 16 MB / 32 request; upload maksimal 4 slot |
| Performa tinggi | Target 12/10 s; 640 MB per arah; download maksimal 128 request, upload 176 request dan 16 slot |
| Browser tanpa streaming | Download maksimal 2 request |
| Timeout transfer frontend | 25 detik per request, termasuk membaca body/ACK |
| Timeout baca upload server | 20 detik sejak handler membaca stream |
| Batas satu sesi | 120 detik |
| Vercel Function maxDuration | 30 detik |

Target durasi adalah **batas lunak**: request yang sudah dimulai diselesaikan sampai berhasil atau timeout. Batas byte selalu membatasi ukuran request berikutnya. Pada koneksi cepat, batas data bisa tercapai jauh sebelum target durasi. Hasil dengan waktu transfer kurang dari **3 detik** diberi catatan karena lebih sensitif terhadap overhead. Maksimum payload logis default per tes adalah **512 MB**, atau 48 MB (Hemat) / 1.280 MB (Performa tinggi), termasuk seluruh pemanasan throughput; byte jaringan dapat berbeda karena content encoding dan overhead header/protokol. UI menjelaskan konsumsi data sebelum GO.

## Riwayat dan privasi

Kunci LocalStorage tetap `lumin-speedtest:history:v1` agar hasil sebelumnya tetap terbaca. Maksimal 20 hasil lengkap, paling baru di atas. Hasil menyimpan waktu, empat metrik, server, sampel RTT, byte/durasi/jumlah request, serta catatan metode. Hasil baru juga menyimpan basis byte, encoded/decoded bytes, content encoding, sumber ukuran, offset/durasi request, pemanasan, serta puncak dan riwayat batas paralel agar penghitungan dapat diaudit. Metode baru bernama `http-rtt-and-sustained-http-v4`; data v1/v2/v3 tetap dibaca dengan metode asalnya. Profil dan aktivitas diturunkan dari hasil valid. Maksimal 128 catatan download dan 176 upload pada v4, hingga 3 transfer pemanasan upload dan 1 download, 16 titik riwayat batas paralel per fase, dan 2.000.000 karakter JSON riwayat membatasi penggunaan storage. Riwayat versi awal tetap diberi metode asalnya. **Public IP tidak disimpan di riwayat.** Tidak ada database, akun, telemetry, atau analytics. Lookup opsional IPinfo Lite mengirim alamat IP publik pengguna ke layanan pihak ketiga ketika halaman dibuka, koneksi kembali online, halaman dipulihkan dari cache navigasi, atau GO ditekan; hasil dan IP tidak disimpan dalam riwayat atau cache aplikasi. IPinfo memiliki kebijakan privasi sendiri: https://ipinfo.io/privacy-policy.

Data storage divalidasi, field yang tidak dikenal dibuang, dan semua output teks menggunakan `textContent`. Jika storage tidak tersedia/penuh/rusak, UI memberi tahu pengguna dan hasil yang sedang aktif tetap dapat disalin. Menekan Hapus riwayat menghapus data untuk origin ini. Browser normal tetap mengirim metadata request yang diperlukan kepada hosting; penyedia hosting dapat memiliki log infrastruktur di luar pengelolaan aplikasi.

## Keamanan dan perlindungan penyalahgunaan

- Upload hanya menerima binary octet-stream tanpa kompresi dan maksimal 4 MB; batas diperiksa sebelum dan selama pembacaan.
- Origin serta Fetch Metadata lintas situs ditolak; tidak ada permissive CORS. Ini perlindungan browser, **bukan autentikasi** untuk klien HTTP non-browser.
- Rate limiter memory terbatas per instance: ping 80, info 30, upload 180 request per 60 detik per alamat klien. Kunci di-hash, map dibatasi 10.000 entry, entry kedaluwarsa dibersihkan saat request tanpa interval permanen.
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

Konfigurasi memakai `framework: null`, output statis `public`, dan root `api/*.js`. `regions: ["sin1"]` mempertahankan Functions Singapura seperti deployment yang teramati. Pengaturan ini dapat diganti dengan region Vercel yang sesuai; Singapura tidak diwajibkan engine, tidak dipilih otomatis berdasarkan pengguna, dan tidak menetapkan lokasi CDN download. Tidak ada catch-all rewrite yang bisa mengubah respons API/file menjadi HTML. `supportsCancellation: true` memungkinkan penghentian Functions ketika klien disconnect. Static payload tidak masuk handler download besar.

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

CLI Vercel dapat memerlukan login, koneksi jaringan, dan pemilihan project. `npx vercel dev` tersedia untuk memeriksa perilaku runtime Vercel lokal; server bawaan `npm run dev` tidak memerlukan login. **Revisi 1.2.3 belum dideploy ke akun Vercel pengguna dari lingkungan pengembangan ini.** v1.1.0 telah diuji pengguna; perubahan terbaru telah diuji secara lokal. Alur browser produksi, throttling, dan perbandingan ulang Ookla menunggu deployment baru.

### Memperbarui deployment yang sudah ada

Ganti source proyek dengan isi paket 1.2.3, termasuk modul provider, engine, profil, UI, dan history, lalu push ke branch yang dipakai Vercel atau jalankan `npx vercel --prod` dari root proyek yang sudah terhubung. Tidak perlu menghapus riwayat atau mengganti domain. Setelah deployment baru berstatus Ready, muat ulang halaman dan pastikan bagian About menampilkan versi 1.2.3 dan informasi koneksi muncul tanpa menjalankan GO. Pastikan deployment memakai source 1.2.3; tombol Redeploy pada commit lama hanya menerbitkan ulang engine lama.

## Pengujian

```bash
npm run build
npm test
```

Suite Node mencakup endpoint HTTP nyata, payload aktual, batas ukuran/status error, timeout, pembatalan, rumus/median/jitter, warm-up, respons invalid/terpotong, gzip/Brotli dengan native Fetch, Resource Timing, fallback byte yang konsisten, callback upload setelah ACK, history/privacy, sesi tunggal, dan controller end-to-end pada server HTTP lokal. Tes paralel menambahkan aritmetika overlap, reservasi budget, warm-up terpisah, adaptasi konkurensi, penghentian seluruh sibling request saat cancel/error, dan perbandingan serial/paralel pada server dengan delay yang dikendalikan. Hasil localhost membuktikan perilaku implementasi, bukan kapasitas internet.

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
7. Buka Rincian transfer: cocokkan jumlah byte dibagi waktu fase dengan Mbps; periksa pemanasan terpisah, puncak request aktif, serta salin diagnostik JSON.
8. Periksa console, overflow layout, scaling gauge/Canvas, reduced-motion, serta Safari/iOS dan Chrome Android pada perangkat nyata.
9. Bandingkan Lumin/Ookla secara bergantian pada browser/perangkat yang sama; jangan jalankan bersamaan. Pertahankan koneksi, VPN/proxy, dan server pembanding yang sama, lalu ambil beberapa pengulangan terpisah. Hindari menganggap satu angka sebagai kalibrasi. Perhatikan budget 48 MB, 512 MB atau 1.280 MB per tes Lumin. Performa tinggi bersifat opt-in; hindari pengulangan cepat karena rate limit 180 request upload per menit per instance dan biaya bandwidth.

## Keterbatasan yang perlu dipahami

- Pengukuran berlangsung pada lapisan aplikasi HTTP, bukan pengukuran packet-level atau kapasitas absolut jalur internet.
- Download CDN dan upload/ping Functions dapat memakai jalur, lokasi, load, dan cold-start berbeda. Konfigurasi default tidak memilih server geografis terdekat secara aktif.
- Paralelisme sampai 8 request download / 16 upload mengurangi waktu menunggu antartransfer, tetapi Fetch tidak menjamin koneksi transport terpisah. Jalur, server, buffering Functions, heuristik adaptasi, dan batas payload masih berbeda dari Ookla. Belum ada klaim setara Ookla atau akurasi absolut.
- Browser/perangkat, Wi-Fi, VPN, proxy, aktivitas lain, overhead HTTP/TLS, buffering, dan timer precision memengaruhi hasil. Tidak ada pengurangan latency dari angka throughput untuk membesarkan angka.
- Fetch upload diperbarui per acknowledgment; pada koneksi lambat angka bisa tidak berubah sampai request selesai. Grafik tidak menginterpolasi byte yang belum dikonfirmasi.
- Untuk download terkompresi, encoded body size diketahui setelah respons selesai sehingga kecepatan diperbarui per file. Jika metadata encoded tidak tersedia, hasil berlabel throughput aplikasi setelah dekompresi tidak dapat dibandingkan langsung dengan ukuran encoded atau total byte jaringan.
- Durasi dibatasi budget data, sehingga koneksi sangat cepat dapat menghasilkan observasi sangat singkat. Koneksi sangat lambat dapat timeout dan akan menampilkan kegagalan yang jelas.
- Riwayat hanya untuk browser/origin ini; tidak tersinkron antarperangkat. Penghapusan data browser menghapus riwayat.
- Browser tanpa Web Locks tetap dilindungi dari sesi ganda di controller/tab yang sama; koordinasi antar-tab tidak dijamin pada browser tersebut.
- Tanpa token/IP publik/hasil lookup yang valid, kartu provider disembunyikan; public IP tetap ditampilkan jika tersedia. Organisasi ASN adalah operator IP publik yang terlihat; VPN, WARP, proxy, dan reseller dapat menyebabkan nama berbeda dari ISP asli. IPinfo Lite tidak mendeteksi VPN atau menjamin lokasi fisik.
- Rate limiting per instance tidak menggantikan firewall terdistribusi. Bandwidth Vercel tetap mengikuti paket dan ketentuan akun.

## Rujukan teknis primer

Keputusan implementasi diperiksa terhadap dokumentasi berikut pada 14 Desember 2026:

- [Vercel: batas body Functions](https://vercel.com/docs/functions/limitations)
- [Vercel: konfigurasi region Functions](https://vercel.com/docs/functions/configuring-functions/region)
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

## Perbaikan responsive v1.2.3

Grid koneksi menyesuaikan jumlah kartu: tiga kolom desktop pada mode IP-only, empat jika provider tersedia; dua kolom pada mobile menengah, satu kolom pada <=380 px. Grid utama, diagnostics dan about memakai `minmax(0, 1fr)`; child flex/grid boleh menyusut, alamat IPv6 dan teks panjang dapat membungkus, tombol dan select menyesuaikan lebar, tabel riwayat dan request memiliki area scroll horizontal internal. Tidak ada `overflow-x: hidden` global untuk menyamarkan overflow. Browser suite menyertakan pemeriksaan layout dan provider opsional; navigasi localhost pada Chromium lingkungan pengembangan diblokir administrator, sehingga hasil visual belum terverifikasi.
