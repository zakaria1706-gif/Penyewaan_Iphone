# KasirKu Desktop

Aplikasi kasir desktop menggunakan Electron dan React. Data produk dan transaksi disimpan lokal di folder data aplikasi Electron, sehingga tetap tersedia setelah aplikasi ditutup.

## Menjalankan aplikasi

1. Pasang Node.js versi LTS.
2. Dari folder proyek jalankan `npm install`.
3. Jalankan `npm run dev` untuk membuka aplikasi desktop dengan hot reload.

Untuk menjalankan versi hasil build frontend, jalankan `npm run build`, lalu `npm start`.

## Login awal

- Username: `admin`
- Password: `12345`

## Fitur

- Ringkasan penjualan hari ini, transaksi, jumlah produk, dan stok menipis.
- Pencarian produk, keranjang, pembayaran, perhitungan kembalian, dan tampilan/cetak struk.
- Tambah, ubah, hapus, dan ekspor CSV produk.
- Riwayat transaksi, detail struk, serta ekspor laporan penjualan ke CSV.
