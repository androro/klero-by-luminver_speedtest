# KLERO by LuminVer

**Internet Speed Test · Test your connection.**

Developer: Lumin Vertikal Studio. Versi **1.5.4**.

## Musim dingin dan bahasa Inggris

Ucapan Natal dan Tahun Baru di atas navigasi mengikuti bahasa pengguna dan tetap tampil saat dekorasi dimatikan. Kepadatan salju dikurangi dari 19 menjadi 8 butir per pola.

- Pilih ❄ di header untuk mematikan atau mengaktifkan tema Natal dan Tahun Baru. Tema aktif secara default sepanjang tahun sampai dimatikan. Lampu, bola Natal, dan salju memakai SVG lokal. Warna mengikuti palet asli KLERO. Lampu berada di bawah navigasi dan tumpukan salju di tepi atas panel Speedtest dan Video. Animasi salju memenuhi layar di keempat halaman, berhenti saat pengujian berlangsung dan mengikuti preferensi pengurangan gerakan perangkat.
- Pilih EN untuk bahasa Inggris atau ID untuk kembali ke bahasa Indonesia. Pergantian bahasa memuat ulang halaman. Tombol bahasa dinonaktifkan saat tes aktif. Hasil tersimpan dapat dibuka kembali di Results.
- Preferensi tersimpan di browser dengan kunci klero:lang dan klero:winter. Jika penyimpanan diblokir, bahasa Inggris juga dapat diakses melalui ?lang=en. Riwayat lama tetap dapat dibaca.
- Kamus bahasa Inggris berada di public/js/en.js. Teks antarmuka asli berfungsi sebagai kunci. Perbarui kamus jika mengubah teks. Tampilan musiman berada di public/css/winter.css.
- Metode tes, kebijakan cache video, API dan konfigurasi Vercel tetap sama.

## Antarmuka seragam (1.4.3)

- Speedtest dan Video memakai lebar instrumen, tombol GO, indikator status, kartu metrik, panel koneksi dan ringkasan yang sama.
- Video menampilkan klip nyata di area instrumen saat tes aktif; hasil dan rincian resolusi muncul setelah tes berakhir. Informasi koneksi diperiksa saat halaman dibuka dan saat GO, dengan preferensi jenis koneksi yang sama.
- Tidak ada perubahan pada engine pengukuran, klip, API, storage hasil, atau konfigurasi Vercel.

## Riwayat video dan lokasi (1.4.2)

- Results memiliki dua tabel: speedtest dan video, masing-masing maksimal 20 hasil, terbaru di atas. Riwayat video menyimpan hasil pemutaran aktual, resolusi tertinggi yang memenuhi kriteria, waktu muat, jumlah dan durasi buffering, konteks provider/jaringan, serta lokasi perkiraan. Tes yang dibatalkan atau tidak pernah memulai pemutaran tidak disimpan.
- Kedua tes mengambil snapshot lokasi ketika mulai; lookup video menggunakan `/api/info` sebelum playback, kegagalan lookup tidak menghalangi tes. Kota/kode wilayah/negara dari Vercel, atau negara provider sebagai fallback. Tidak menyimpan IP, GPS, atau koordinat. Lokasi tidak tersedia ditampilkan sebagai tidak tercatat; hasil lama tidak ditebak.
- Riwayat video memakai `klero:video-history:v1`, kunci riwayat speedtest tetap. Salin hasil menyertakan lokasi. Tombol Hapus riwayat menghapus kedua jenis riwayat. Penghapusan/penyimpanan gagal diberi pemberitahuan. Tidak ada perubahan algoritme, API, atau konfigurasi Vercel.

## Perbaikan tes video (1.4.1)

Web Locks tidak lagi menggabungkan `ifAvailable` dan `signal` (kombinasi yang ditolak browser). Pemeriksaan pembatalan dilakukan sebelum dan saat callback lock, sedangkan AbortSignal tetap diteruskan ke pemutaran. Tes lain yang sedang berjalan tetap mencegah tes video dimulai. Pesan kesalahan membedakan masalah jaringan, codec/file, izin autoplay, timeout, dan pembatasan browser. Metode penilaian resolusi, waktu muat, buffering, aset video, speedtest dan API tidak berubah.

## Lokasi perkiraan dan tes video (1.4.0)

- Halaman utama menampilkan kota dan negara dari header geolokasi IP Vercel (`x-vercel-ip-city`, `x-vercel-ip-country`, `x-vercel-ip-country-region`). Jika kota tidak tersedia, tampil kode wilayah/negara yang tersedia; jika hanya negara provider diketahui, tampil negara itu. Tidak meminta GPS atau token baru. Pada 1.4.0 lokasi belum disimpan; sejak 1.4.2 lokasi perkiraan disimpan bersama hasil, tanpa IP. VPN, proxy, dan routing ISP dapat menghasilkan lokasi berbeda.
- Tab **Video** (`/video.html`) adalah tes independen yang harus dimulai pengguna. Speedtest biasa tidak mengunduh klip video. Web Locks memakai identifier lama untuk menolak tes bersamaan antar-tab pada browser yang mendukungnya. Cancel, offline, pagehide, dan tab tidak aktif membatalkan playback dan melepas sumber video.
- Lima klip sintetis asli H.264 MP4 tanpa audio, masing-masing 8 detik, 24 fps, dengan resolusi 360p, 720p, 1080p, 1440p, 2160p. Bitrate target encoder 0,7 / 2,5 / 5 / 9 / 16 Mbps. Total aset sekitar 34,8 MB desimal, trafik aktual dapat berbeda akibat Range/retry. Klip dibuat dari FFmpeg testsrc2, bukan dari YouTube/Netflix.
- `playing` pertama menentukan waktu muat sejak sumber dipasang dan pemutaran diminta. `waiting` setelah pemutaran dimulai sampai `playing` berikutnya atau tes berakhir mengukur buffering; episode di bawah 250 ms tidak dihitung. Timeout per klip 45 detik. Kriteria lulus: video selesai, tinggi video cocok, waktu muat <=5 detik, total buffering <=0,5 detik. Tes berhenti pada tingkat pertama yang tidak lulus. Ringkasan memakai tingkat tertinggi yang lulus atau sampel terakhir jika tidak ada yang lulus; rincian tiap tingkat ditampilkan. Tidak mengklaim kemampuan 4K universal atau hasil layanan streaming tertentu. Playback singkat dipengaruhi perangkat/codec, kebijakan browser, dan buffering awal; ini bukan pengukuran berkelanjutan atau kualitas decoder yang tervalidasi.
- File disajikan dari CDN yang sama dengan query unik, no-store, dan byte ranges; server lokal mendukung HTTP 206 untuk MP4. Tidak ada Function transfer besar baru. Riwayat video tersedia sejak 1.4.2.
- Tidak perlu konfigurasi baru. Jalankan `npm install` untuk font Geist, `npm run build`, `npm test`, dan deploy proyek seperti sebelumnya. Verifikasi produksi video dan lokasi setelah deployment.

## Koneksi lambat dan tampilan terpusat (1.3.8)

Download memulai pemanasan 16 KB, dengan pilihan payload 4/16/64/256 KB serta 1/5/10 MB. Ukuran meningkat berdasarkan transfer aktual; probe lebih dari 2 detik menahan download pada satu request aktif. Upload memulai 16 KB dan menyesuaikan ukuran hingga 4 MB, dengan pembatasan paralel pada ACK awal yang lambat. Durasi target fase tetap lunak; request yang berjalan ditunggu hingga selesai atau gagal. Warm-up dan kuota data tetap terpisah. Timer frontend 60 detik di-reset hanya ketika ada aktivitas nyata. Ping maksimal 30 detik, loaded latency 15 detik per probe, sesi maksimal 10 menit. Server upload tetap memiliki batas 20 detik membaca body dan batas Function 30 detik; gateway juga bisa menolak transfer. Tidak dijamin semua koneksi ekstrem dapat menyelesaikan tes. AbortController dan Cancel tetap aktif. Hasil tidak diisi dengan data buatan.

Gauge tetap di tengah saat GO, metrik dan grafik muncul di bawah tanpa perpindahan posisi gauge. Skala awal pengukuran mengikuti besaran terukur; angka tidak dianimasikan menjadi sampel palsu. Animasi status hanya aktif saat pengujian dan mengikuti prefers-reduced-motion. Tombol Ubah disembunyikan hanya ketika browser melaporkan koneksi fisik; estimasi dan pilihan manual tetap bisa dikoreksi.

## Tipografi Geist (sejak 1.3.7)

Geist Variable untuk antarmuka, wordmark dan angka utama; Geist Mono Variable untuk skala, satuan, label grafik dan angka riwayat yang sebelumnya monospace. Fontsource memasang font berlisensi SIL OFL 1.1 sebagai dua dependency build, bukan library runtime. `npm run fonts:prepare` menyalin stylesheet normal, file yang dirujuknya, dan lisensi ke `public/assets/fonts/`. Build, dev, start, dan browser QA menyiapkan aset secara otomatis. Font disajikan dari origin KLERO, tanpa CDN font eksternal atau perubahan CSP. Fallback system font tetap tersedia. Sumber: https://fontsource.org/fonts/geist/about dan https://fontsource.org/fonts/geist-mono/about. Tidak ada perubahan engine, API, konfigurasi Vercel, atau layout.

## Tampilan awal ringkas (1.3.6)

Sebelum GO, hanya panel speedometer dan informasi koneksi ditampilkan di konten utama; navigasi dan footer tetap tersedia. Metrik dan grafik muncul saat tes dimulai, kualitas koneksi dan ringkasan muncul setelah tes berhasil. Jika gagal atau dibatalkan, kembali ke tampilan ringkas, dengan status atau pesan kegagalan yang tetap terlihat. Pengaturan profil, deteksi koneksi, riwayat, dan algoritme tidak berubah.

## Hybrid Network Detection (1.3.5)

- Informasi jaringan otomatis tersedia saat lookup provider selesai. Jika browser tidak melaporkan tipe fisik, KLERO memakai aturan nama organisasi yang konservatif dari lookup IP/ASN yang sudah ada, tidak mengirim request tambahan.
- Kategori "Operator seluler", "Broadband", dan "Seluler / broadband" merupakan perkiraan kategori provider, bukan konfirmasi perangkat memakai seluler/Wi-Fi/LAN. Nama organisasi yang tidak dikenali, termasuk sejumlah VPN/cloud, tidak diklasifikasikan. ASN numerik saja tidak cukup. `effectiveType` tidak digunakan untuk menebak media koneksi.
- Tekan Ubah, pilih Wi-Fi, LAN, Seluler, atau Otomatis. Preferensi berlaku untuk tes berikutnya dan tetap ada setelah reload. Tidak wajib memilih sebelum GO. Pilihan yang tersimpan dapat dikoreksi kapan saja di luar pengujian.
- Riwayat menyimpan sumber informasi (manual, browser, provider, unknown), provider, dan kategori perkiraan jika ada. Public IP tidak disimpan. Data lama tetap kompatibel. Estimasi dihitung ulang saat Initialize menggunakan lookup terbaru; jika gagal, tidak memakai estimasi lama.
- Referensi tentang operator campuran: https://www.telkomsel.com/indihome (Telkomsel menyediakan layanan fixed dan mobile). Tidak ada klaim bahwa ASN tertentu selalu berarti jenis akses tertentu.

## Tampilan sederhana dan latency saat transfer (1.3.4)

- Halaman utama dan salinan hasil tidak lagi menampilkan ACK, jumlah request, byte body, atau rincian pemanasan. Detail teknis tetap tersedia melalui panel opsional dan JSON. Pemberitahuan penggunaan kuota dan pengiriman IP dipersingkat; penjelasan lengkap tersedia di About.
- Download latency dan upload latency: median RTT HTTP ke `/api/ping` ketika fase transfer terukur berjalan, tidak termasuk pemanasan. Probe pertama dijadwalkan 150 ms setelah fase dimulai, maksimal 16 percobaan per fase, jarak 750 ms setelah tiap percobaan, timeout 15 detik. Minimal dua sampel positif selesai sebelum akhir fase. Jika sampel kurang, tampilkan —. Probe yang masih aktif dibatalkan saat fase berakhir.
- Probe menambah sedikit trafik dan dapat memengaruhi kondisi jaringan; bukan ping ICMP atau latency ke server aplikasi tertentu. Download dan upload latency diukur menuju endpoint ping, yang dapat berbeda dari edge CDN download. Byte probe tidak dimasukkan dalam pembilang throughput dan durasi transfer tidak ditambah dengan waktu probe setelah fase selesai. Tidak ada perubahan API, budget payload, algoritme throughput, atau konfigurasi Vercel.
- Riwayat menyimpan sampel latency baru, tanpa mengarang nilai untuk hasil lama. Skor kualitas tetap menggunakan metrik sebelumnya.


## Identitas dan kompatibilitas

Wordmark `klero.`, atribusi `by LuminVer`, ikon K dan titik, metadata SEO/Open Graph/Twitter Card, serta kartu berbagi lokal. URL metadata menggunakan domain deployment yang sebelumnya digunakan (`https://lumin-speedtest.vercel.app/`); perbarui canonical, og:url, og:image dan twitter:image pada ketiga halaman jika domain berubah. Tidak ada PWA manifest atau light mode pada baseline, sehingga tidak ditambahkan.

Namespace internal `lumin-speedtest:history:v1` dan `lumin-speedtest:measurement` sengaja tidak diubah. Riwayat lama tetap terbaca pada origin yang sama; domain baru memiliki LocalStorage terpisah. Nama produk pada laporan versi lama dinormalisasi ke KLERO untuk konsistensi, tanpa mengubah angka pengujian historis. Folder ZIP kini `klero/`; untuk deployment yang sudah berjalan, salin **isinya** ke root repository lama tanpa mengubah pengaturan Vercel.

Laporan rebranding dan validasi: `docs/TEST-REPORT.md`.

## Penyempurnaan visual (v1.3.2)

- Palet graphite netral; eucalyptus untuk hasil download dan status aktif, biru lembut untuk seri upload.
- Gauge dengan busur warna solid, tick yang terkalibrasi, tanpa glow. Grafik Canvas tetap memakai sampel nyata.
- Grid spacing 4 px, teks antarmuka lebih terbaca, ikon garis, tombol dengan radius 8 px, fokus keyboard dan kontrol sentuh.
- Layout fluid desktop dan mobile, penanganan teks panjang dan tabel scroll internal.
- Label fase grafik mengikuti status: Siap, Live, Selesai, Terhenti. Tidak ada metrik fiktif atau perubahan perhitungan.
- Audit dan batas verifikasi: `docs/TEST-REPORT.md`.

Pendekatan visual diadaptasi dari [Unslop](https://heydamir.design/unslop) oleh Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), berlisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Kualitas koneksi dan riwayat (v1.3.0)

- `/` (`public/index.html`): speedtest, grafik, informasi koneksi, empat indikator kualitas, hasil dan diagnostik sesi.
- `/results.html`: riwayat, salin hasil, hapus riwayat; tidak memulai pengujian atau lookup provider.
- `/about.html`: metode, privasi, dan tabel lengkap ambang kualitas; tidak memulai pengujian atau lookup provider.
- Link lama `/#results` dan `/#about` diarahkan ke halaman masing-masing oleh modul frontend. Semua halaman memakai origin yang sama, jadi riwayat tetap terbaca tanpa migrasi. Navigasi keluar dari halaman speedtest saat tes aktif membatalkan sesi (perilaku pagehide yang sudah ada); tidak menyimpan hasil parsial.
- Empat indikator Browsing, Gaming, Streaming, Video call menggunakan SVG orisinal dan lima titik. Skor 0–5 dihitung dari hasil lengkap, bukan perkiraan sebelum tes atau angka hardcoded. Ambang heuristik KLERO ditentukan dalam `public/js/quality.js` dan didokumentasikan di `/about.html#quality-method`. Streaming hanya menggunakan download; lainnya menilai download, upload, RTT HTTP dan variasi RTT. Tingkat tertinggi yang memenuhi semua ambang dipakai. Skor tidak mengukur performa layanan langsung, packet loss, loaded latency, buffer, codec atau server game. Tidak menjamin pengalaman tertentu.
- Jenis koneksi: `navigator.connection.type` (wifi, ethernet, cellular) jika didukung. API terbatas: https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation/type. `effectiveType` tidak mengidentifikasi jenis koneksi fisik, sehingga tidak dipakai. Pilihan manual Wi-Fi, LAN, Seluler tersedia dengan label sumber manual. Jika browser tidak mendukung, organisasi dari lookup IP/ASN yang berhasil dapat diberi kategori perkiraan provider (seluler, broadband, atau campuran). Nama/ASN yang tidak dikenali tetap tidak disimpulkan; tampil Belum dipilih. Tombol Ubah membuka pilihan native. Preferensi disimpan pada `klero:network-preference:v1` (kegagalan LocalStorage tidak menghalangi tes). Pilihan manual selalu menang atas deteksi browser, dan deteksi browser menang atas perkiraan provider. Snapshot manual/browser diambil saat GO; estimasi provider dihitung ulang dari respons /api/info pada Initialize. Mengganti pilihan setelah hasil tidak menulis ulang riwayat. Tidak ada lookup tambahan atau penyimpanan IP.
- Provider dan ASN dari lookup sukses saat Initialize disimpan bersama hasil, serta muncul di salinan teks/JSON. Tidak menyimpan IP publik atau objek client. Riwayat lama tanpa field ini tampil Tidak tercatat; tidak diberi metadata dari koneksi sekarang. Provider VPN/proxy dapat berbeda dari ISP asli.
- Responsif: indikator kualitas 4 kolom desktop, 2 kolom mobile; informasi koneksi 5/3/2/1 kolom sesuai lebar layar. Tabel riwayat dan ambang kualitas mempunyai scroll internal.

## Grafik upload real-time (v1.2.5)

Browser memakai `XMLHttpRequest.upload` event `progress` untuk POST same-origin ke `/api/upload`. Nilai sementara memakai jumlah byte payload yang dilaporkan browser pada request aktif, ditambah byte yang telah diakui. Counter per request monoton, tidak boleh melebihi payload, dan dikeluarkan dari kumpulan progres ketika ACK tervalidasi sehingga tidak dihitung dua kali. Sampel diambil saat event nyata terjadi (maksimal sekitar 10/s), bukan hasil interpolasi. Jika browser mengirim event jarang, grafik tetap dapat memiliki sedikit titik. Pemanasan tidak menghasilkan sampel terukur. Grafik memberi label progres browser dan menandai titik akhir ACK; nilai sementara bukan bukti byte sudah diterima server.

Hasil akhir, budget, timeout, pembatalan, adaptasi concurrency, dan riwayat tetap menggunakan metode lama. Tanpa XHR, Fetch dipakai dan grafik hanya berubah saat ACK; jika XHR tidak melaporkan progres, grafik juga tetap ACK-only. Tidak ada retry otomatis atau upload tambahan. XHR secara native mengikuti redirect; URL respons akhir divalidasi agar hasil dari endpoint yang dialihkan tidak diterima. Endpoint deployment harus tetap same-origin dan tidak melakukan redirect.

Speedtest HTTP yang ringan, transparan, dan dapat dijalankan dengan **HTML, CSS, Vanilla JavaScript ES Modules, serta Vercel Functions**. Tidak menggunakan framework frontend, database, CDN JavaScript, font eksternal, atau dependency runtime.

Semua angka berasal dari request dan transfer aktual. State awal menampilkan `—`; tidak ada angka contoh yang dipakai sebagai hasil, animasi throughput palsu, metrik packet loss, atau estimasi ISP yang dikarang.

## Deteksi provider dari Public IP tanpa token (v1.2.4)

Kartu provider, Public IP, server dan waktu selalu terlihat. GET /api/info memeriksa IP publik pengguna saat halaman dibuka, koneksi kembali online, halaman dipulihkan, dan GO ditekan. Backend menggunakan IPWhois (`https://ipwho.is/<ip>`) tanpa konfigurasi token; apabila `IPINFO_TOKEN` tersedia, IPinfo Lite digunakan sebagai gantinya. Tidak ada perpindahan otomatis ke layanan lain jika lookup gagal. Nama organisasi ASN diprioritaskan, dengan nama ISP dari IPWhois sebagai cadangan. Jika lookup gagal, kartu tetap tampil dengan status Tidak terdeteksi; Public IP dan server tetap independen.

IPWhois mendokumentasikan 1.000 request/hari per IP klien pemanggil pada endpoint gratis, tanpa SLA. Egress Vercel dapat dipakai bersama oleh banyak pengguna, sehingga limit bukan kuota per pengunjung KLERO. HTTP 429 ditangani tanpa retry. Informasi: https://ipwhois.io/documentation dan https://ipwhois.io/terms. Jika menggunakan IPinfo, konfigurasi IPINFO_TOKEN tetap opsional melalui Vercel Environment Variables, jangan menaruh token di frontend atau Git. Token invalid tidak memicu pengiriman IP ke penyedia lain.

Backend hanya menggunakan IP dari header Vercel tepercaya; IP dari query diabaikan. IPv4/IPv6 publik divalidasi. HTTPS, host tetap, redirect dilarang, timeout 3 detik, pembatalan dan validasi respons tetap berlaku. Lookup berada di luar pengukuran throughput. Tidak ada cache IP, retry, atau penyimpanan IP dalam riwayat. Lokal biasa tidak melakukan lookup. client.lookupStatus: ok, no-public-ip, atau unavailable; kegagalan lookup tidak menghentikan speedtest. API eksternal diuji dengan fixture, bukan panggilan nyata.

IP publik dikirim ke satu layanan lookup sesuai konfigurasi. Data IP oleh [IPWhois](https://ipwhois.io) atau [IPinfo](https://ipinfo.io). Kebijakan privasi: https://ipwhois.io/privacy dan https://ipinfo.io/privacy-policy. VPN/WARP/proxy dapat membuat organisasi yang terdeteksi berbeda dari ISP langganan pengguna.

## Mulai lokal

Gunakan **Node.js 24.x**. Jalankan `npm install` untuk memasang dua paket font build sebelum menjalankan aplikasi. Tes unit/integrasi tetap menggunakan Node tanpa library runtime.

```bash
cd klero
npm install
npm run dev
```

Buka **http://127.0.0.1:3000** dan tekan **GO**. `npm start` menjalankan server development yang sama. Port dapat diubah dengan `PORT=3001 npm run dev`; host default `127.0.0.1`, dapat diubah melalui `HOST` untuk pengujian LAN yang disengaja. Akses LAN tanpa HTTPS dapat membatasi clipboard atau fitur secure-context browser.

Jangan membuka `public/index.html` melalui `file://`, dan jangan hanya memakai static file server untuk menjalankan seluruh speedtest: ketiga API harus tersedia pada origin yang sama. Server Node permanen hanya diperlukan untuk development lokal. Deployment Vercel menggunakan Functions sesuai request.

**Tes localhost mengukur koneksi ke server development. Angkanya bukan kecepatan internet atau kapasitas ISP.** Aplikasi memberi label konteks lokal pada server, hasil salinan, dan riwayat.

## Fitur

- Desain graphite dengan aksen eucalyptus dan seri grafik upload biru lembut; logo SVG orisinal dipertahankan.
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
- Informasi server aktual; public IP hanya ketika tersedia dari Vercel, serta deteksi organisasi ASN/negara melalui IPWhois tanpa token atau IPinfo Lite jika `IPINFO_TOKEN` dikonfigurasi.
- Dukungan `prefers-reduced-motion`, fokus keyboard, skip link, label aksesibilitas, dan status pengujian.
- Tab yang menjadi tidak aktif membatalkan tes agar throttling/suspend browser tidak menghasilkan hasil menyesatkan.

## Audit proyek

Workspace awal tidak memiliki source aplikasi, `package.json`, `vercel.json`, repository Git, atau instruksi `AGENTS.md` yang berlaku. Pencarian berkas bernama KLERO/Speedtest juga tidak menemukan proyek sebelumnya. Proyek baru dibangun tanpa menghapus atau mengubah proyek lain.

Struktur dasar permintaan dipertahankan. Tambahan `lib/`, `scripts/`, dan `tests/` memisahkan helper API, server development/generator payload, dan pengujian. Helper tidak ditempatkan di dalam `api/` agar tidak diterbitkan sebagai endpoint tambahan.

### Audit perbaikan 1.0.1

Error `Payload dikompresi oleh server. Pengukuran dihentikan agar jumlah byte tidak menyesatkan.` berhasil direproduksi pada deployment pengguna, https://lumin-speedtest.vercel.app/. Source versi 1.0.0 menolak setiap `Content-Encoding` selain `identity` sebelum membaca body download. Revisi ini mempertahankan API, payload, dan desain yang sudah ada; penanganan ukuran terkompresi ditambahkan pada engine, visualisasi, serta penyimpanan hasil. Perbaikan 1.0.1 kemudian dipasang pengguna dan berhasil menyelesaikan pengujian browser. Riwayat error ini dipertahankan untuk menjelaskan alasan pemisahan encoded/decoded bytes.

### Audit perbaikan 1.1.0

Paket 1.0.1 yang tersimpan diperiksa ulang: 40 berkas sama persis dengan baseline sebelum perubahan. Implementasi sebelumnya menunggu setiap request selesai, memakai penjumlahan durasi request, serta memulai upload dengan potongan kecil. Pada dua hasil yang diberikan dalam sesi browser yang sama, KLERO 1.0.1 menghasilkan download 95,15 Mbps dan upload 18,34 Mbps, sedangkan screenshot Ookla menunjukkan 510,56 Mbps dan 518,55 Mbps. Itu observasi awal, bukan benchmark ulang versi ini atau bukti bahwa semua selisih disebabkan satu faktor.

Versi ini mengganti scheduler kedua arah dengan pool paralel bersama, memisahkan pemanasan, mempertahankan pemeriksaan byte/kompresi, dan menambah diagnostik. Tidak ada pengali hasil, angka target dari Ookla, atau pengurangan ping dari waktu transfer. Payload, desain, API dasar, dan data riwayat lama dipertahankan. Region Functions dipatok ke `sin1`, mengikuti konfigurasi deployment yang teramati; region ini dapat diubah dan tidak diwajibkan oleh engine. Versi 1.1.0 kemudian diuji pengguna melalui Vercel; hasil yang diberikan menjadi baseline audit 1.2.0.

### Audit perbaikan 1.2.0

Paket v1.1.0 aktual diekstrak dan diperiksa. Benchmark pengguna: Patungan 4,70/0,90 Mbps, KLERO 293,47/34,86 Mbps, Ookla 516,83/426,27 Mbps (download/upload). KLERO mencapai 8 request paralel, tetapi upload mengakui 48,61 MB dalam 11,16 s pada 27 request (rata-rata 1,80 MB); batas data belum tercapai. Source menunjukkan pool sebelumnya sudah mengisi slot kosong, bukan batch yang menunggu semua request. Namun target ACK 1,5 s dapat mengecilkan payload ketika beberapa request berbagi bandwidth. Revisi ini menjaga ukuran lebih stabil, melakukan pilot paralel sebelum fase terukur, dan mengukur aktivitas aktual. Data belum membuktikan bahwa Vercel adalah satu-satunya bottleneck.

## Struktur akhir

```text
klero/
  api/
    ping.js
    upload.js
    info.js
  lib/
    server.js
  public/
    index.html
    results.html
    about.html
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

`/api/info` di lokal mengembalikan `platform: "local"`, region/IP/ISP `null`, dan nama server development. Di Vercel, `VERCEL_REGION` dibaca hanya jika cocok pola kode region, dan alamat publik dibaca hanya dari header IP yang dipasang Vercel. Backend melakukan lookup IP publik melalui IPWhois tanpa token, atau IPinfo Lite jika token dikonfigurasi. Aplikasi tidak mengarang lokasi serta tidak mengembalikan token atau daftar environment variables. Region Functions bukan jaminan lokasi edge CDN yang melayani download.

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

Pemanasan memakai satu file **16 KB**. Engine memilih ukuran 4/16/64/256 KB atau 1/5/10 MB berdasarkan estimasi laju transfer aktual dan sisa budget. Pemanasan dikeluarkan dari byte dan waktu hasil, tetapi dihitung dalam batas data/request. Bila budget tidak menyisakan satu file terukur, pemanasan dilewati dengan alasan yang dicatat.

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

Satu pool payload acak maksimal 4 MB disiapkan menggunakan `crypto.getRandomValues()` **di luar waktu transfer**. Data bukan file pengguna. Satu request pemanasan berukuran hingga 16 KB dijalankan terlebih dahulu. Ukuran awal terukur dipilih berdasarkan laju ACK aktual, lalu bertambah hingga 4 MB bila kondisi memungkinkan. Pada Standar/Performa tinggi, dua pilot paralel tambahan dijalankan jika probe pertama selesai dalam 2 detik dan budget memungkinkan. Semua pemanasan dikeluarkan dari hasil tetapi tetap masuk budget. Probe awal lebih dari 2 detik membatasi fase upload pada satu request aktif. Profil Hemat melewati pilot tambahan.

Ukuran payload sustained dipertahankan pada ACK normal: dua ACK berturut-turut lebih dari 8 s untuk payload ukuran saat ini dapat memicu penurunan hingga setengahnya; ACK di bawah 2 s dapat menaikkan hingga dua kali ukuran sebelumnya, maksimal batas server. Sisa budget boleh menghasilkan payload lebih kecil. Jika warm-up tidak tersedia, mulai maksimal 250 KB. Pool langsung mengisi slot kosong selama target waktu dan budget mengizinkan, tanpa menunggu semua request satu batch. Ini tidak menjamin semua koneksi transport independen atau jaringan penuh.

Server membaca setiap chunk, menambah penghitung byte, dan membuang referensi chunk setelah diproses. Server tidak menyimpan, melakukan parsing isi, mengunggah ke storage, atau memproses payload setelah selesai. Header `Content-Length` divalidasi, tetapi byte aktual tetap dihitung dan dibatasi ketika data datang.

Waktu frontend dimulai sebelum `fetch(POST)` dan berakhir setelah seluruh respons acknowledgment dibaca. Hasil hanya dihitung jika `receivedBytes` sama dengan jumlah byte yang dikirim. Waktu ini mencakup upload, overhead server, dan perjalanan respons kecil kembali ke browser. Vercel dapat melakukan buffering pada gateway/runtime sebelum handler berjalan. Field opsional `readDurationMs` hanya mengukur interval baca body di handler; ia bukan waktu upload dari browser dan **tidak dipakai** sebagai penyebut throughput atau untuk mengoreksi hasil. Tidak ada koreksi dengan mengurangi ping.

**XHR melaporkan progres upload pada browser, bukan byte yang telah diterima server.** Gauge/grafik dapat diperbarui sementara dari progres aktual browser, dan hasil akhir hanya menerima ACK tervalidasi. Jika XHR tidak tersedia, Blob POST melalui Fetch tetap digunakan dengan pembaruan setelah ACK.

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

Gauge dan grafik memperlihatkan **rata-rata throughput berjalan pada fase**. Download diperbarui sekitar setiap 200 ms saat ada data terukur baru; upload dapat diperbarui sekitar setiap 100 ms dari event progres nyata browser (sementara), atau ACK jika progres tidak tersedia. Titik akhir upload memakai ACK server. Download terkompresi dengan basis encoded hanya bertambah setelah ukuran body diketahui. Tidak ada animasi Mbps saat pemanasan atau sebelum byte yang sah tersedia.

Bagian **Rincian transfer** menyajikan waktu fase, total durasi request sebagai pembanding audit, alasan berhenti, puncak request aktif, pemanasan, dan tabel per request. Offset awal/akhir relatif terhadap fasenya. Pemanasan mempunyai interval sendiri, bukan offset yang dimasukkan ke fase terukur. Tombol salin diagnostik menghasilkan JSON tervalidasi tanpa URL cache-busting, payload, atau IP klien.

Aktivitas upload langsung menunjukkan request aktif, selesai, byte dijadwalkan dan byte dikonfirmasi; yang dijadwalkan bukan bukti byte terkirim. Rincian hasil menampilkan rata-rata request aktif (integral durasi request / durasi fase), idle (gabungan interval tanpa request), dan rata-rata ukuran payload. Tidak ada pengurangan interval idle/ACK atau pemilihan hanya sampel tertinggi. Kalibrasi memberi kesempatan jalur mencapai keadaan lebih stabil, tetapi hasil utama tetap agregat seluruh fase terukur, bukan estimator steady-state terpisah.

### Batas waktu dan data

| Komponen | Batas default |
| --- | --- |
| Informasi server | 6 detik/request |
| Ping | 30 detik/request, 1 warm-up + 9 sampel |
| Target download | 12 detik fase terukur; maksimal 256 MB payload setelah dekompresi atau 64 request, termasuk pemanasan |
| Target upload | 10 detik fase terukur; maksimal 256 MB atau 80 request, termasuk pemanasan |
| Paralel Standar | Download awal 2, maksimal 8; upload awal 4, maksimal 12 (dapat mulai 2 setelah kalibrasi lambat) |
| Hemat | Target 6 s per arah; download 32 MB / 24 request; upload 16 MB / 32 request; upload maksimal 4 slot |
| Performa tinggi | Target 12/10 s; 640 MB per arah; download maksimal 128 request, upload 176 request dan 16 slot |
| Browser tanpa streaming | Download maksimal 2 request |
| Timeout transfer frontend | 60 detik tanpa aktivitas teramati (header, chunk download, progres XHR) |
| Timeout baca upload server | 20 detik sejak handler membaca stream |
| Batas satu sesi | 10 menit |
| Vercel Function maxDuration | 30 detik |

Target durasi adalah **batas lunak**: request yang sudah dimulai diselesaikan sampai berhasil atau timeout. Batas byte selalu membatasi ukuran request berikutnya. Pada koneksi cepat, batas data bisa tercapai jauh sebelum target durasi. Hasil dengan waktu transfer kurang dari **3 detik** diberi catatan karena lebih sensitif terhadap overhead. Maksimum payload logis default per tes adalah **512 MB**, atau 48 MB (Hemat) / 1.280 MB (Performa tinggi), termasuk seluruh pemanasan throughput; byte jaringan dapat berbeda karena content encoding dan overhead header/protokol. UI menjelaskan konsumsi data sebelum GO.

## Riwayat dan privasi

Kunci LocalStorage tetap `lumin-speedtest:history:v1` agar hasil sebelumnya tetap terbaca. Maksimal 20 hasil lengkap, paling baru di atas. Hasil menyimpan waktu, empat metrik, server, sampel RTT, byte/durasi/jumlah request, serta catatan metode. Hasil baru juga menyimpan basis byte, encoded/decoded bytes, content encoding, sumber ukuran, offset/durasi request, pemanasan, serta puncak dan riwayat batas paralel agar penghitungan dapat diaudit. Metode baru bernama `http-rtt-and-sustained-http-v4`; data v1/v2/v3 tetap dibaca dengan metode asalnya. Profil dan aktivitas diturunkan dari hasil valid. Maksimal 128 catatan download dan 176 upload pada v4, hingga 3 transfer pemanasan upload dan 1 download, 16 titik riwayat batas paralel per fase, dan 2.000.000 karakter JSON riwayat membatasi penggunaan storage. Riwayat versi awal tetap diberi metode asalnya. **Public IP tidak disimpan di riwayat.** Tidak ada database, akun, telemetry, atau analytics. Lookup IPWhois atau IPinfo Lite mengirim alamat IP publik pengguna ke layanan pihak ketiga ketika halaman dibuka, koneksi kembali online, halaman dipulihkan dari cache navigasi, atau GO ditekan; IP tidak disimpan dalam riwayat atau cache aplikasi; nama organisasi dan ASN kini disimpan bersama hasil lengkap. Kebijakan privasi pihak ketiga: https://ipinfo.io/privacy-policy dan https://ipwhois.io/privacy.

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
3. Pilih framework **Other**, Node.js **24.x**, Build Command **`npm run build`**, Output Directory **`public`**. Jika repository membungkus proyek di folder lain, set Root Directory ke folder yang memuat `package.json` (misalnya `klero` untuk ekstraksi baru; pertahankan root yang ada pada proyek lama).
4. Pastikan Install Command menggunakan default Vercel (`npm install`) dan tidak melewati devDependencies (jangan gunakan `--omit=dev`). Font disiapkan oleh `prebuild`. `vercel.json` sudah menyediakan `NODEJS_HELPERS=0`. Pastikan tidak ada pengaturan project yang mengubahnya menjadi nilai lain. Ini flag nonsecret resmi untuk menonaktifkan body helper pada standalone Node Functions dan menjaga raw request stream. Bila dipindahkan ke pengaturan Environment Variables dashboard, terapkan nilai `0` untuk Production dan Preview, lalu redeploy.
5. Deploy, lalu buka URL **HTTPS** deployment. Periksa `/api/ping`, `/api/info`, ketiga payload, dan jalankan GO.

Konfigurasi memakai `framework: null`, output statis `public`, dan root `api/*.js`. `regions: ["sin1"]` mempertahankan Functions Singapura seperti deployment yang teramati. Pengaturan ini dapat diganti dengan region Vercel yang sesuai; Singapura tidak diwajibkan engine, tidak dipilih otomatis berdasarkan pengguna, dan tidak menetapkan lokasi CDN download. Tidak ada catch-all rewrite yang bisa mengubah respons API/file menjadi HTML. `supportsCancellation: true` memungkinkan penghentian Functions ketika klien disconnect. Static payload tidak masuk handler download besar.

### Melalui CLI (opsional)

Dengan Node/npm terpasang dan akses akun Vercel:

```bash
cd klero
npm install
npm run build
npm test
npx vercel
# Setelah preview dan endpoint diverifikasi:
npx vercel --prod
```

CLI Vercel dapat memerlukan login, koneksi jaringan, dan pemilihan project. `npx vercel dev` tersedia untuk memeriksa perilaku runtime Vercel lokal; server bawaan `npm run dev` tidak memerlukan login. **Revisi 1.4.3 belum dideploy ke akun Vercel pengguna dari lingkungan pengembangan ini.** v1.1.0 telah diuji pengguna; perubahan terbaru telah diuji secara lokal. Alur browser produksi, throttling, dan perbandingan ulang Ookla menunggu deployment baru.

### Memperbarui deployment yang sudah ada

Ganti source proyek dengan isi paket 1.4.3, termasuk modul provider, engine, profil, UI, dan history, lalu push ke branch yang dipakai Vercel atau jalankan `npx vercel --prod` dari root proyek yang sudah terhubung. Tidak perlu menghapus riwayat atau mengganti domain. Setelah deployment baru berstatus Ready, muat ulang halaman dan pastikan bagian About menampilkan versi 1.4.3 dan informasi koneksi muncul tanpa menjalankan GO. Pastikan deployment memakai source 1.4.3; tombol Redeploy pada commit lama hanya menerbitkan ulang engine lama.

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
9. Bandingkan KLERO/Ookla secara bergantian pada browser/perangkat yang sama; jangan jalankan bersamaan. Pertahankan koneksi, VPN/proxy, dan server pembanding yang sama, lalu ambil beberapa pengulangan terpisah. Hindari menganggap satu angka sebagai kalibrasi. Perhatikan budget 48 MB, 512 MB atau 1.280 MB per tes KLERO. Performa tinggi bersifat opt-in; hindari pengulangan cepat karena rate limit 180 request upload per menit per instance dan biaya bandwidth.

## Keterbatasan yang perlu dipahami

- Pengukuran berlangsung pada lapisan aplikasi HTTP, bukan pengukuran packet-level atau kapasitas absolut jalur internet.
- Download CDN dan upload/ping Functions dapat memakai jalur, lokasi, load, dan cold-start berbeda. Konfigurasi default tidak memilih server geografis terdekat secara aktif.
- Paralelisme sampai 8 request download / 16 upload mengurangi waktu menunggu antartransfer, tetapi Fetch tidak menjamin koneksi transport terpisah. Jalur, server, buffering Functions, heuristik adaptasi, dan batas payload masih berbeda dari Ookla. Belum ada klaim setara Ookla atau akurasi absolut.
- Browser/perangkat, Wi-Fi, VPN, proxy, aktivitas lain, overhead HTTP/TLS, buffering, dan timer precision memengaruhi hasil. Tidak ada pengurangan latency dari angka throughput untuk membesarkan angka.
- Progres upload XHR dilaporkan browser dan dapat muncul tidak merata atau sekaligus; bukan bukti byte diterima server. Fetch atau browser tanpa event progres tetap ACK-only. Tidak ada titik sintetis.
- Untuk download terkompresi, encoded body size diketahui setelah respons selesai sehingga kecepatan diperbarui per file. Jika metadata encoded tidak tersedia, hasil berlabel throughput aplikasi setelah dekompresi tidak dapat dibandingkan langsung dengan ukuran encoded atau total byte jaringan.
- Durasi dibatasi budget data, sehingga koneksi sangat cepat dapat menghasilkan observasi sangat singkat. Koneksi lambat tetap diukur selama aktivitas teramati; kegagalan masih dapat terjadi akibat tidak ada respons, batas sesi, atau batas server.
- Riwayat hanya untuk browser/origin ini; tidak tersinkron antarperangkat. Penghapusan data browser menghapus riwayat.
- Browser tanpa Web Locks tetap dilindungi dari sesi ganda di controller/tab yang sama; koordinasi antar-tab tidak dijamin pada browser tersebut.
- Tanpa IP publik atau hasil lookup valid, kartu provider tetap terlihat dengan status Tidak terdeteksi; public IP tetap ditampilkan jika tersedia. Organisasi ASN adalah operator IP publik yang terlihat; VPN, WARP, proxy, dan reseller dapat menyebabkan nama berbeda dari ISP asli. IPinfo Lite tidak mendeteksi VPN atau menjamin lokasi fisik.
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

Grid koneksi menampilkan lima kartu desktop, tiga kolom pada tablet, dua kolom pada mobile menengah, satu kolom pada <=380 px. Grid utama, diagnostics dan about memakai `minmax(0, 1fr)`; child flex/grid boleh menyusut, alamat IPv6 dan teks panjang dapat membungkus, tombol dan select menyesuaikan lebar, tabel riwayat dan request memiliki area scroll horizontal internal. Tidak ada `overflow-x: hidden` global untuk menyamarkan overflow. Browser suite menyertakan pemeriksaan layout dan provider dan IPv6; navigasi localhost pada Chromium lingkungan pengembangan diblokir administrator, sehingga hasil visual belum terverifikasi.
