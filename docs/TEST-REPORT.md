# Lumin Speedtest v1.3.2 — Gauge cleanup

## Ringkasan

Perubahan ini menghapus lingkaran tipis terluar di speedometer pada halaman Speedtest. Engine pengukuran, API, riwayat, kualitas koneksi, provider lookup, dan halaman lain tidak diubah.

## Perubahan

- Menghapus elemen SVG `circle.gauge-orbit` dari `public/index.html`
- Menghapus style `.gauge-orbit` dari `public/css/components.css`
- Memperbarui versi aplikasi ke **1.3.2**

## Verifikasi

- `npm run build`
- `npm test`

Tidak ada perubahan pada logika pengukuran atau struktur data riwayat.
