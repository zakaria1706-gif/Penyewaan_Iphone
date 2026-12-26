# SewaPhone

SewaPhone adalah aplikasi desktop penyewaan iPhone berbasis Electron dan React. Data disimpan dalam database SQLite lokal dan lampiran identitas/foto disimpan di direktori data aplikasi Electron.

## Menjalankan aplikasi

1. Pasang Node.js LTS (Node 20.19 atau lebih baru).
2. Dari folder proyek, jalankan `npm install`.
3. Jalankan `npm run dev` untuk membuka aplikasi desktop.
4. Pada pembukaan pertama, buat username dan password admin. Tidak ada akun/password bawaan.

Jika baru memasang Node.js, tutup dan buka kembali VS Code agar PATH terbaru terbaca. Terminal workspace memakai Command Prompt agar `npm.cmd` berjalan tanpa bergantung pada skrip PowerShell; pengaturan execution policy Windows tidak diubah.

Perintah `npm start` membangun frontend lalu menjalankan aplikasi desktop. `npm test` menjalankan pengujian perhitungan sewa dan skema database; `npm run build` hanya membangun frontend.

## Installer Windows dan pembaruan

- Buat installer Windows 64-bit dengan `npm run dist:win`. File `.exe` akan dibuat di folder `release`; komputer pemakai tidak perlu memasang Node.js.
- Installer memasang aplikasi untuk pengguna Windows saat ini, membuat shortcut Start Menu/Desktop, dan menjaga database/lampiran di folder data pengguna saat aplikasi diperbarui.
- Aplikasi terpasang memeriksa GitHub Releases saat dibuka, mengunduh versi baru otomatis, lalu menampilkan tombol **Pasang** untuk memulai ulang dan menerapkan pembaruan.
- Untuk menerbitkan versi: naikkan `version` di `package.json`, commit dan push perubahan, buat tag yang sama (contoh `v1.0.2`), lalu push tag tersebut. GitHub Actions akan menjalankan tes, membangun installer, dan menerbitkan aset rilis untuk updater.
- Alur rilis menggunakan repository publik `zakaria1706-gif/Penyewaan_Iphone`. Installer belum ditandatangani sertifikat code-signing, sehingga Windows SmartScreen mungkin menampilkan peringatan saat pertama kali dipasang.

## Pemulihan akun admin

Instal ulang aplikasi tidak menghapus database pengguna, pelanggan, dan transaksi. Jika satu-satunya password admin terlupa, tutup SewaPhone lalu buka Windows Run (`Win+R`) dengan perintah:

```text
"%LOCALAPPDATA%\Programs\SewaPhone\SewaPhone.exe" --recover-admin-password
```

Masukkan username admin dan password baru (minimal 10 karakter). Mode ini hanya mereset satu akun admin dan mencatat aktivitas pemulihan; data penyewaan, pelanggan, unit, serta lampiran tetap tersimpan. Setelah berhasil, tutup aplikasi dan buka kembali secara normal. Jalankan pada akun Windows yang sama dengan akun yang menyimpan data SewaPhone.

## Debug di VS Code

1. Pastikan dependensi sudah terpasang dengan `npm install`.
2. Buka folder proyek di VS Code, lalu pilih **Run and Debug** → **SewaPhone: Debug** dan tekan **F5**.
3. Breakpoint proses utama Electron bisa dipasang di `electron/main.cjs`; breakpoint UI React bisa dipasang di `src/`.

Konfigurasi debug menjalankan Vite dan Electron, lalu menghubungkan debugger ke proses utama (port 9229) dan renderer (port 9222). Untuk menjalankan tanpa debugger, gunakan `npm run dev`.

## Fitur

- Inventaris unit per IMEI: pindai barcode melalui webcam atau input IMEI manual, isi otomatis nilai IMEI yang lolos pemeriksaan digit, dan cegah IMEI ganda; model, kapasitas, warna, nomor seri, kondisi, kesehatan baterai, tarif, deposit, aksesori, dan status tercatat per unit.
- Data pelanggan: identitas, kontak darurat, alamat, dokumen identitas, status, dan riwayat sewa.
- Transaksi sewa, DP/pelunasan, deposit, metode pembayaran tunai/transfer/QRIS/kartu, invoice, dan bukti serah terima; nota mendukung cetak thermal 58 mm melalui dialog printer Windows.
- Tarif sewa per jam yang dihitung proporsional per menit dan paket 6 jam dengan durasi tepat kelipatan 6 jam; denda kedua jenis sewa waktu tetap mengikuti aturan denda keterlambatan umum berbasis tarif harian prorata per menit.
- Pengembalian unit: pemeriksaan IMEI/aksesori, kondisi, foto, denda, biaya kerusakan, potongan/refund deposit, dan status unit.
- Reservasi sehari penuh atau rentang tanggal/jam dengan pemeriksaan bentrok, kalender bulanan, dashboard jatuh tempo/terlambat, laporan Excel (.xlsx) dan PDF, serta backup database.
- Akun admin/kasir, password scrypt-hash, pembatasan percobaan login, hak akses, dan catatan aktivitas.
- Tema gelap kontras lembut, tampilan yang menyesuaikan ukuran layar, dan ukuran jendela awal yang mengikuti area layar komputer.

## Aturan perhitungan

- Durasi adalah selisih tanggal mulai dan tanggal jatuh tempo; sewa di hari yang sama dihitung minimal satu hari.
- Paket mingguan dibulatkan ke minggu penuh berikutnya; paket bulanan menggunakan periode 30 hari dan dibulatkan ke bulan penuh berikutnya.
- Denda paket harian/mingguan/bulanan memakai tarif harian untuk setiap hari kalender setelah tanggal jatuh tempo.
- Sewa per jam ditagih proporsional per menit; pecahan rupiah dibulatkan ke atas. Denda sewa per jam memakai tarif harian yang diprorata per menit keterlambatan.
- Paket 6 jam harus berlangsung tepat 6, 12, 18 jam, dan seterusnya. Setiap blok ditagih memakai tarif per 6 jam pada data unit; denda terlambat tetap memakai tarif harian prorata per menit.
- Deposit digunakan terlebih dahulu untuk menutup denda/biaya kerusakan. Sisa deposit dikembalikan; kekurangan biaya tetap tercatat sebagai tagihan.
- Unit hanya dapat disewa/reservasi bila tidak memiliki jadwal yang tumpang tindih. Tanggal yang sama dihitung bentrok.

## Penyimpanan dan keamanan

Database `iphone-rental.sqlite` serta direktori `attachments` berada di folder data aplikasi Electron milik pengguna, bukan di folder proyek. Lokasi data dapat diketahui melalui direktori `userData` Electron di Windows. Fitur **Backup** membuat satu folder berisi database dan semua lampiran; simpan salinan di lokasi aman.

Password tidak disimpan dalam bentuk teks. Dokumen identitas dan foto kondisi bersifat sensitif, disimpan lokal tanpa enkripsi file tambahan; lindungi akun Windows dan backup. File data lama `kasirku-data.json` tidak diubah atau dimigrasikan karena transaksi penjualan tidak dapat dipetakan secara aman menjadi transaksi sewa. Aplikasi ini ditujukan untuk satu komputer lokal dan belum menyediakan sinkronisasi multi-perangkat atau akses jarak jauh.

File `MainForm.cs`, `FORMLOGIN.cs`, dan `Kasir.csproj` adalah sisa aplikasi C# lama; aplikasi desktop aktif dijalankan melalui `src/` dan `electron/`.
