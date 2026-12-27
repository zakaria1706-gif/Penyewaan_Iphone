# Aumi Sewa iPhone

Aumi Sewa iPhone adalah aplikasi desktop penyewaan iPhone berbasis Electron dan React. Data disimpan dalam database SQLite lokal dan lampiran identitas/foto disimpan di direktori data aplikasi Electron.

## Menjalankan aplikasi

1. Pasang Node.js LTS (Node 20.19 atau lebih baru).
2. Dari folder proyek, jalankan `npm install`.
3. Jalankan `npm run dev` untuk membuka aplikasi desktop.
4. Pada pembukaan pertama, buat username dan password super admin. Tidak ada akun/password bawaan.

Jika baru memasang Node.js, tutup dan buka kembali VS Code agar PATH terbaru terbaca. Terminal workspace memakai Command Prompt agar `npm.cmd` berjalan tanpa bergantung pada skrip PowerShell; pengaturan execution policy Windows tidak diubah.

Perintah `npm start` membangun frontend lalu menjalankan aplikasi desktop. `npm test` menjalankan pengujian perhitungan sewa dan skema database; `npm run build` hanya membangun frontend.

## Installer Windows dan pembaruan

- Buat installer Windows 64-bit dengan `npm run dist:win`. File `.exe` akan dibuat di folder `release`; komputer pemakai tidak perlu memasang Node.js.
- Installer memasang aplikasi untuk pengguna Windows saat ini, membuat shortcut Start Menu/Desktop, dan menjaga database/lampiran di folder data pengguna saat aplikasi diperbarui.
- Saat berganti nama dari SewaPhone, aplikasi mencari dan memakai database lokal lama yang ada sehingga instalasi baru tidak membuat akun kosong atau menghapus histori.
- Aplikasi terpasang memeriksa GitHub Releases saat dibuka, mengunduh versi baru otomatis, lalu menampilkan tombol **Pasang** untuk memulai ulang dan menerapkan pembaruan.
- Untuk menerbitkan versi: naikkan `version` di `package.json`, commit dan push perubahan, buat tag yang sama, lalu push tag tersebut. GitHub Actions akan menjalankan tes, membangun installer, dan menerbitkan aset rilis untuk updater.
- Alur rilis menggunakan repository publik `zakaria1706-gif/Penyewaan_Iphone`. Installer belum ditandatangani sertifikat code-signing, sehingga Windows SmartScreen mungkin menampilkan peringatan saat pertama kali dipasang.

## Pemulihan akun admin

Instal ulang aplikasi tidak menghapus database pengguna, pelanggan, dan transaksi. Jika satu-satunya password admin terlupa, tutup aplikasi lalu jalankan file `Aumi Sewa iPhone.exe` dari folder instalasinya melalui Windows Run (`Win+R`) dengan argumen:

```text
"%LOCALAPPDATA%\Programs\Aumi Sewa iPhone\Aumi Sewa iPhone.exe" --recover-admin-password
```

Masukkan username admin dan password baru (minimal 10 karakter). Mode ini hanya mereset satu akun admin dan mencatat aktivitas pemulihan; data penyewaan, pelanggan, unit, serta lampiran tetap tersimpan. Setelah berhasil, tutup aplikasi dan buka kembali secara normal. Jalankan pada akun Windows yang sama dengan akun yang menyimpan data aplikasi.

## Debug di VS Code

1. Pastikan dependensi sudah terpasang dengan `npm install`.
2. Buka folder proyek di VS Code, lalu pilih **Run and Debug** → **Aumi Sewa iPhone: Debug** dan tekan **F5**.
3. Breakpoint proses utama Electron bisa dipasang di `electron/main.cjs`; breakpoint UI React bisa dipasang di `src/`.

Konfigurasi debug menjalankan Vite dan Electron, lalu menghubungkan debugger ke proses utama (port 9229) dan renderer (port 9222). Untuk menjalankan tanpa debugger, gunakan `npm run dev`.

## Fitur

- Inventaris unit per IMEI: pindai barcode melalui webcam atau input IMEI manual, isi otomatis nilai IMEI yang lolos pemeriksaan digit, dan cegah IMEI ganda; model, kapasitas, warna, nomor seri, kondisi, kesehatan baterai, tarif, aksesori, dan status tercatat per unit. Kasir juga dapat menambah, mengubah, dan mengarsipkan unit.
- Data pelanggan: identitas, kontak darurat, alamat, dokumen identitas, status, dan riwayat sewa.
- Transaksi sewa dengan paket 1, 6, 12, atau 24 jam maupun beberapa hari, diskon nominal rupiah, pilihan pembayaran awal lunas/sebagian, metode pembayaran tunai/transfer/QRIS/kartu, invoice, dan bukti serah terima. Masukkan NIK pada form sewa untuk memilih pelanggan yang terdaftar atau membuka form data diri pelanggan baru. Admin dan kasir dapat mendaftarkan pelanggan baru dari alur tersebut. Sewa aktif dapat diperpanjang 6 jam, 12 jam, atau beberapa hari; jadwal diperiksa agar tidak bentrok. Admin dan super admin dapat mengedit transaksi aktif tanpa mengubah riwayat pembayaran.
- Pengaturan printer thermal Windows atau Bluetooth langsung untuk kertas 58 atau 80 mm. Bluetooth langsung mengirim ESC/POS melalui port COM keluar dengan kecepatan serial yang dapat dipilih (printer Bluetooth Classic harus dipasangkan di Windows); nota mencantumkan tanggal dan pukul pengembalian.
- Pengembalian unit: pemeriksaan IMEI/aksesori, kondisi, foto, denda, biaya kerusakan, dan status unit. Informasi deposit pada data historis tetap tersimpan di database, tetapi tidak ditampilkan atau ditawarkan untuk transaksi baru.
- Reservasi paket 1, 6, 12, atau 24 jam dengan pemeriksaan bentrok, kalender bulanan, dashboard jatuh tempo/terlambat, laporan Excel (.xlsx) dan PDF, serta backup database.
- Akun super admin/admin/kasir, password scrypt-hash, pembatasan percobaan login, hak akses, dan catatan aktivitas. Semua akun admin yang sudah ada dipromosikan menjadi super admin saat pembaruan pertama; akun pertama pada instalasi baru juga menjadi super admin. Super admin memiliki akses penuh dan dapat menghapus transaksi sewa/reservasi secara permanen; rincian pembayaran, perpanjangan, dan pengembalian yang terkait ikut dihapus, sementara data unit, pelanggan, dan audit log dipertahankan.
- Tema gelap kontras lembut, tampilan yang menyesuaikan ukuran layar, dan ukuran jendela awal yang mengikuti area layar komputer.

## Aturan perhitungan

- Durasi paket jam transaksi baru harus tepat sama dengan paket yang dipilih: 1, 6, 12, atau 24 jam. Sewa beberapa hari memakai tarif harian dikalikan jumlah hari.
- Admin dan super admin boleh mencatat waktu mulai sewa sebelum waktu sekarang; akun kasir hanya dapat memilih waktu sekarang atau setelahnya.
- Potongan harga nominal tidak boleh melebihi subtotal sewa. Transaksi baru wajib mencatat pembayaran awal: lunas atau jumlah sebagian yang positif; sisa pembayaran tetap dicatat saat pelunasan.
- Perpanjangan dikenakan tarif paket 6 jam/12 jam atau tarif harian dikalikan jumlah hari, menggunakan tarif yang tersimpan pada transaksi. Pembayaran perpanjangan dicatat sekali bila diterima; sisa biayanya masuk ke transaksi yang sama.
- Denda sewa waktu memakai tarif harian yang diprorata per menit keterlambatan.
- Unit hanya dapat disewa/reservasi bila tidak memiliki jadwal yang tumpang tindih. Tanggal yang sama dihitung bentrok.

## Penyimpanan dan keamanan

Database `iphone-rental.sqlite` serta direktori `attachments` berada di folder data aplikasi Electron milik pengguna, bukan di folder proyek. Lokasi data dapat diketahui melalui direktori `userData` Electron di Windows. Fitur **Backup** membuat satu folder berisi database dan semua lampiran; simpan salinan di lokasi aman.

Password tidak disimpan dalam bentuk teks. Dokumen identitas dan foto kondisi bersifat sensitif, disimpan lokal tanpa enkripsi file tambahan; lindungi akun Windows dan backup. File data lama `kasirku-data.json` tidak diubah atau dimigrasikan karena transaksi penjualan tidak dapat dipetakan secara aman menjadi transaksi sewa. Aplikasi ini ditujukan untuk satu komputer lokal dan belum menyediakan sinkronisasi multi-perangkat atau akses jarak jauh.

File `MainForm.cs`, `FORMLOGIN.cs`, dan `Kasir.csproj` adalah sisa aplikasi C# lama; aplikasi desktop aktif dijalankan melalui `src/` dan `electron/`.
