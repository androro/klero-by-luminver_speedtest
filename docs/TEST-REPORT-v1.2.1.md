# KLERO v1.2.1 — Laporan implementasi dan pengujian

> Arsip hasil pengujian sebelum rebranding; nama produk ditulis sebagai KLERO untuk konsistensi. Angka dan metode historis tetap sama.

Baseline: ZIP v1.2.0 yang diekstrak ulang. Node.js v22.16.0 tersedia; target deployment tetap 24.x. Laporan lama dipertahankan di `docs/TEST-REPORT-v1.2.0.md`.

## Perubahan

- `lib/provider.js`: lookup IPinfo Lite server-side, validasi IP publik IPv4/IPv6, host tetap, Bearer token, deadline 3 detik, abort, no-store, validasi field dan fallback aman.
- `api/info.js`: hanya memakai IP tepercaya yang sudah dideteksi, tanpa input alamat dari query. Mempertahankan response server dan batas upload. Lookup tidak wajib dan tidak menghentikan speedtest.
- `public/js/speedtest.js`: hanya penyesuaian normalisasi data koneksi; metode pengukuran dan urutan fase tidak berubah. `app.js`, `index.html`, CSS: organisasi ASN, negara, status konfigurasi, atribusi, dan pemberitahuan privasi. IP/provider tidak disimpan ke history.
- `.env.example` kosong; token nyata harus dikonfigurasi pada Vercel. Tidak ada dependency runtime baru.

## Pengujian

`npm run build`: lulus. `npm test`: 135 lulus, 0 gagal, 0 skip. 125 tes baseline tetap lulus (fixture controller juga menguji data provider tidak masuk hasil), ditambah 10 tes provider. Cakupan baru: IP nonpublik, token kosong, URL/auth/redirect, IPv6, error HTTP/JSON/jaringan, data salah, timeout fetch dan body, abort caller, integrasi HTTP lokal dengan header Vercel dan respons IPinfo yang disimulasikan. Integrasi memeriksa bahwa query IP diabaikan, token tidak masuk respons, dan header no-store tetap ada.

Tidak ada request sungguhan ke IPinfo atau token produksi tersedia; respons eksternal disimulasikan. Browser/QA visual versi ini dan deployment Vercel belum dijalankan. Tidak ada klaim benchmark speedtest baru. Pengguna harus menambahkan IPINFO_TOKEN dan deploy source 1.2.1 untuk menguji provider nyata.
