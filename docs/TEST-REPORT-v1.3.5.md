# KLERO v1.3.5 - Hybrid Network Detection

## Implementasi
- Baseline: ZIP KLERO v1.3.4 yang diekstrak tanpa menghapus file.
- `public/js/network-context.js`: prioritas manual > browser > perkiraan kategori provider > belum dipilih. Kategori provider selalu berjenis fisik unknown; tidak menyamakan ASN dengan media koneksi. Aturan nama bersifat konservatif, tidak mencakup semua provider, dan tidak memastikan teknologi akses. Provider campuran diberi label seluler / broadband; sejumlah nama VPN/cloud tidak diklasifikasikan.
- `public/index.html`, `public/css/components.css`, `public/js/app.js`: tombol Ubah, pilihan native yang dapat diakses keyboard, preferensi LocalStorage dengan fallback, pembaruan preview setelah lookup, kontrol terkunci saat tes.
- `public/js/speedtest.js`: snapshot manual/browser dipertahankan; estimasi provider dihitung ulang ketika informasi koneksi saat Initialize diterima. Riwayat menyimpan label sumber dan kategori menggunakan validasi yang sama; tidak menyimpan IP. Pilihan baru tidak menulis ulang hasil lama.
- `public/about.html`, `README.md`, `package.json`: dokumentasi dan versi. `tests/browser.mjs`, `tests/controller.test.mjs`, `tests/hybrid-network.test.mjs`: validasi dan regresi.
- Tidak ada request lookup tambahan, dependency runtime baru, perubahan API, konfigurasi Vercel, payload, profil, algoritme download/upload/ping, jitter, ataupun loaded latency.

## Verifikasi
- Node.js 22.16.0. Target deployment tetap Node 24.x.
- `npm run build`: berhasil.
- `npm test`: 183 lulus, 0 gagal, 0 skip (175 baseline + 8 tes tambahan).
- `node --check public/js/app.js` dan `node --check tests/browser.mjs`: berhasil.
- SHA-256 file API, vercel.json, download.js, upload.js, ping.js, loaded-latency.js, dan transfer-pool.js sama dengan ZIP baseline.
- Chromium diluncurkan untuk uji pilihan/reload/responsif, tetapi navigasi localhost gagal dengan ERR_BLOCKED_BY_ADMINISTRATOR. Interaksi aktual, responsive visual, lookup produksi, dan deployment belum diverifikasi. Suite browser disertakan untuk pemeriksaan pada lingkungan yang mendukung.

## Deploy
Ganti source dengan isi folder klero dalam ZIP, jalankan build/tes dan deploy pada project Vercel yang sama. About menampilkan KLERO / 1.3.5. Tidak perlu token atau variabel baru. Pilihan manual tersimpan per origin browser. Riwayat lama tetap tersedia pada origin yang sama.
