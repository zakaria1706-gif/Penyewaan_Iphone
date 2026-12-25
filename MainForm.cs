using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows.Forms;

namespace Kasir
{
    /// <summary>
    /// Form utama aplikasi kasir. Data contoh dan transaksi disimpan selama aplikasi berjalan.
    /// </summary>
    public class MainForm : Form
    {
        private sealed class Produk
        {
            public int Id;
            public string Nama;
            public string Kategori;
            public string Barcode;
            public decimal Harga;
            public int Stok;
        }

        private sealed class BarisKeranjang
        {
            public Produk Produk;
            public int Jumlah;
            public decimal Subtotal { get { return Produk.Harga * Jumlah; } }
        }

        private sealed class BarisJual
        {
            public string Kode;
            public DateTime Waktu;
            public string Kasir;
            public int JumlahItem;
            public decimal Total;
            public decimal Bayar;
            public decimal Kembalian;
            public string Rincian;
        }

        private readonly string namaKasir;
        private readonly CultureInfo budaya = new CultureInfo("id-ID");
        private readonly List<Produk> produk = new List<Produk>();
        private readonly List<BarisKeranjang> keranjang = new List<BarisKeranjang>();
        private readonly List<BarisJual> penjualan = new List<BarisJual>();
        private int idBerikutnya = 1;

        private TabControl tab;
        private DataGridView gridKatalog, gridKeranjang, gridProduk, gridRiwayat;
        private TextBox txtCariProduk, txtCariKatalog, txtNama, txtKategori, txtBarcode, txtHarga, txtStok, txtBayar, txtCariRiwayat;
        private Label lblSubtotal, lblTotal, lblKembalian, lblKasir;
        private Label lblPenjualanHariIni, lblTransaksiHariIni, lblProdukAktif, lblStokMenipis;
        private NumericUpDown numJumlah;
        private int? idProdukTerpilih;

        public MainForm() : this("Admin") { }

        public MainForm(string namaKasir)
        {
            this.namaKasir = String.IsNullOrWhiteSpace(namaKasir) ? "Admin" : namaKasir.Trim();
            IsiDataContoh();
            BangunTampilan();
            MuatSemuaData();
        }

        private void IsiDataContoh()
        {
            TambahProdukAwal("Buku Tulis 38 Lembar", "Alat Tulis", "899100100001", 4500m, 45);
            TambahProdukAwal("Pulpen Hitam", "Alat Tulis", "899100100002", 3000m, 60);
            TambahProdukAwal("Pensil 2B", "Alat Tulis", "899100100003", 2500m, 35);
            TambahProdukAwal("Penghapus", "Alat Tulis", "899100100004", 2000m, 28);
            TambahProdukAwal("Air Mineral 600 ml", "Minuman", "899100100005", 4000m, 24);
            TambahProdukAwal("Snack", "Makanan", "899100100006", 2500m, 18);
        }

        private void TambahProdukAwal(string nama, string kategori, string barcode, decimal harga, int stok)
        {
            produk.Add(new Produk { Id = idBerikutnya++, Nama = nama, Kategori = kategori, Barcode = barcode, Harga = harga, Stok = stok });
        }

        private void BangunTampilan()
        {
            Text = "KasirKu | Sistem Kasir";
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(1000, 650);
            Size = new Size(1200, 780);
            BackColor = Color.FromArgb(245, 247, 250);
            Font = new Font("Segoe UI", 9F);

            var header = new Panel { Dock = DockStyle.Top, Height = 62, BackColor = Color.FromArgb(35, 75, 125), Padding = new Padding(18, 0, 16, 0) };
            var judul = new Label { Text = "KASIRKU", Dock = DockStyle.Left, Width = 190, ForeColor = Color.White, Font = new Font("Segoe UI", 17F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft };
            lblKasir = new Label { Text = "Kasir: " + this.namaKasir, Dock = DockStyle.Right, Width = 250, ForeColor = Color.White, Font = new Font("Segoe UI", 10F), TextAlign = ContentAlignment.MiddleRight };
            header.Controls.Add(lblKasir);
            header.Controls.Add(judul);

            tab = new TabControl { Dock = DockStyle.Fill, Padding = new Point(14, 6), Font = new Font("Segoe UI", 9.5F) };
            tab.TabPages.Add(BuatHalamanRingkasan());
            tab.TabPages.Add(BuatHalamanTransaksi());
            tab.TabPages.Add(BuatHalamanProduk());
            tab.TabPages.Add(BuatHalamanRiwayat());
            Controls.Add(tab);
            Controls.Add(header);
        }

        private TabPage Halaman(string teks)
        {
            return new TabPage(teks) { BackColor = Color.FromArgb(245, 247, 250), Padding = new Padding(14) };
        }

        private TabPage BuatHalamanRingkasan()
        {
            var page = Halaman("Ringkasan");
            var layout = new TableLayoutPanel { Dock = DockStyle.Top, Height = 210, ColumnCount = 4, RowCount = 2, Padding = new Padding(2) };
            for (int i = 0; i < 4; i++) layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 25F));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 34F));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            var sambutan = new Label { Text = "Ringkasan Toko", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 17F, FontStyle.Bold), ForeColor = Color.FromArgb(35, 55, 80) };
            layout.Controls.Add(sambutan, 0, 0);
            layout.SetColumnSpan(sambutan, 4);
            lblPenjualanHariIni = LabelAngka("Rp0", "Penjualan hari ini");
            lblTransaksiHariIni = LabelAngka("0", "Transaksi hari ini");
            lblProdukAktif = LabelAngka("0", "Produk terdaftar");
            lblStokMenipis = LabelAngka("0", "Produk stok menipis");
            layout.Controls.Add(Kartu(lblPenjualanHariIni), 0, 1);
            layout.Controls.Add(Kartu(lblTransaksiHariIni), 1, 1);
            layout.Controls.Add(Kartu(lblProdukAktif), 2, 1);
            layout.Controls.Add(Kartu(lblStokMenipis), 3, 1);

            var bawah = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 100, Padding = new Padding(2, 16, 2, 0), FlowDirection = FlowDirection.LeftToRight };
            bawah.Controls.Add(Tombol("Buka Transaksi", delegate { tab.SelectedIndex = 1; }, 170));
            bawah.Controls.Add(Tombol("Kelola Produk & Stok", delegate { tab.SelectedIndex = 2; }, 200));
            bawah.Controls.Add(Tombol("Lihat Riwayat", delegate { tab.SelectedIndex = 3; }, 160));
            var info = new Label { Text = "Pilih menu di atas untuk mulai melayani pelanggan. Gunakan menu Produk & Stok untuk memperbarui daftar barang.", Dock = DockStyle.Top, Height = 50, ForeColor = Color.DimGray, Padding = new Padding(4, 12, 0, 0) };
            page.Controls.Add(info);
            page.Controls.Add(bawah);
            page.Controls.Add(layout);
            return page;
        }

        private Label LabelAngka(string angka, string judul)
        {
            return new Label { Text = angka + "\n" + judul, Dock = DockStyle.Fill, Font = new Font("Segoe UI", 12F, FontStyle.Bold), ForeColor = Color.FromArgb(35, 75, 125), TextAlign = ContentAlignment.MiddleCenter, Tag = judul };
        }

        private Panel Kartu(Control isi)
        {
            var p = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, Margin = new Padding(5), Padding = new Padding(8) };
            p.Controls.Add(isi);
            return p;
        }

        private TabPage BuatHalamanTransaksi()
        {
            var page = Halaman("Transaksi");
            var split = new SplitContainer { Dock = DockStyle.Fill, SplitterDistance = 510, BackColor = page.BackColor, BorderStyle = BorderStyle.None, FixedPanel = FixedPanel.Panel2 };
            var kiri = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Padding = new Padding(0, 0, 8, 0) };
            kiri.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            kiri.RowStyles.Add(new RowStyle(SizeType.Absolute, 44F));
            kiri.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            kiri.Controls.Add(new Label { Text = "Pilih Produk", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 15F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            txtCariProduk = new TextBox { Dock = DockStyle.Fill, PlaceholderText = "Cari nama, kategori, atau barcode...", Margin = new Padding(0, 5, 0, 7) };
            txtCariProduk.TextChanged += delegate { MuatKatalog(); };
            kiri.Controls.Add(txtCariProduk, 0, 1);
            gridKatalog = BuatGrid();
            gridKatalog.CellDoubleClick += delegate { TambahPilihanKeKeranjang(); };
            kiri.Controls.Add(gridKatalog, 0, 2);
            split.Panel1.Controls.Add(kiri);

            var kanan = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 6, Padding = new Padding(8, 0, 0, 0) };
            kanan.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            kanan.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            kanan.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            kanan.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            kanan.RowStyles.Add(new RowStyle(SizeType.Absolute, 95F));
            kanan.RowStyles.Add(new RowStyle(SizeType.Absolute, 52F));
            kanan.Controls.Add(new Label { Text = "Keranjang", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 15F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            gridKeranjang = BuatGrid();
            kanan.Controls.Add(gridKeranjang, 0, 1);

            var kontrolJumlah = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.LeftToRight, WrapContents = false, Padding = new Padding(0, 5, 0, 0) };
            numJumlah = new NumericUpDown { Minimum = 1, Maximum = 9999, Value = 1, Width = 70, Height = 28 };
            kontrolJumlah.Controls.Add(new Label { Text = "Jumlah:", AutoSize = true, Padding = new Padding(0, 6, 4, 0) });
            kontrolJumlah.Controls.Add(numJumlah);
            kontrolJumlah.Controls.Add(Tombol("Tambah", delegate { TambahPilihanKeKeranjang(); }, 92));
            kontrolJumlah.Controls.Add(Tombol("Hapus Baris", delegate { HapusBarisKeranjang(); }, 112));
            kanan.Controls.Add(kontrolJumlah, 0, 2);

            var ringkasan = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2, BackColor = Color.White, Padding = new Padding(9, 2, 9, 2) };
            ringkasan.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 55F));
            ringkasan.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 45F));
            ringkasan.Controls.Add(new Label { Text = "Subtotal", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            ringkasan.Controls.Add(new Label { Text = "Total", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, Font = new Font("Segoe UI", 10F, FontStyle.Bold) }, 0, 1);
            lblSubtotal = new Label { Text = "Rp0", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight };
            lblTotal = new Label { Text = "Rp0", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight, Font = new Font("Segoe UI", 11F, FontStyle.Bold), ForeColor = Color.FromArgb(35, 75, 125) };
            ringkasan.Controls.Add(lblSubtotal, 1, 0);
            ringkasan.Controls.Add(lblTotal, 1, 1);
            kanan.Controls.Add(ringkasan, 0, 3);

            var pembayaran = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2, Padding = new Padding(8, 3, 8, 3), BackColor = Color.White };
            pembayaran.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 47F));
            pembayaran.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 53F));
            pembayaran.Controls.Add(new Label { Text = "Uang diterima", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            txtBayar = new TextBox { Dock = DockStyle.Fill, TextAlign = HorizontalAlignment.Right, PlaceholderText = "Masukkan nominal" };
            txtBayar.TextChanged += delegate { HitungKembalian(); };
            pembayaran.Controls.Add(txtBayar, 1, 0);
            pembayaran.Controls.Add(new Label { Text = "Kembalian", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft }, 0, 1);
            lblKembalian = new Label { Text = "Rp0", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight, Font = new Font("Segoe UI", 10F, FontStyle.Bold) };
            pembayaran.Controls.Add(lblKembalian, 1, 1);
            kanan.Controls.Add(pembayaran, 0, 4);

            var tombolBayar = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.RightToLeft, Padding = new Padding(0, 7, 0, 0) };
            tombolBayar.Controls.Add(Tombol("Bayar & Cetak Struk", delegate { SelesaikanTransaksi(); }, 175, true));
            tombolBayar.Controls.Add(Tombol("Kosongkan", delegate { KosongkanKeranjang(); }, 100));
            kanan.Controls.Add(tombolBayar, 0, 5);
            split.Panel2.Controls.Add(kanan);
            page.Controls.Add(split);
            return page;
        }

        private TabPage BuatHalamanProduk()
        {
            var page = Halaman("Produk & Stok");
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1, Padding = new Padding(0) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 68F));
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 32F));
            var kiri = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Padding = new Padding(0, 0, 10, 0) };
            kiri.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            kiri.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            kiri.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            kiri.Controls.Add(new Label { Text = "Daftar Produk & Stok", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 15F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            txtCariKatalog = new TextBox { Dock = DockStyle.Fill, PlaceholderText = "Cari produk...", Margin = new Padding(0, 4, 0, 6) };
            txtCariKatalog.TextChanged += delegate { MuatTabelProduk(); };
            kiri.Controls.Add(txtCariKatalog, 0, 1);
            gridProduk = BuatGrid();
            gridProduk.SelectionChanged += delegate { PilihProdukUntukEdit(); };
            kiri.Controls.Add(gridProduk, 0, 2);
            layout.Controls.Add(kiri, 0, 0);

            var editor = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 12, Padding = new Padding(12, 0, 0, 0) };
            editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            for (int i = 0; i < 5; i++) editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 28F));
            editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 34F));
            editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            editor.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            editor.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            editor.Controls.Add(new Label { Text = "Form Produk", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 15F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            editor.Controls.Add(LabelField("Nama produk"), 0, 1); txtNama = Field(); editor.Controls.Add(txtNama, 0, 2);
            editor.Controls.Add(LabelField("Kategori"), 0, 3); txtKategori = Field(); editor.Controls.Add(txtKategori, 0, 4);
            editor.Controls.Add(LabelField("Barcode / kode"), 0, 5); txtBarcode = Field(); editor.Controls.Add(txtBarcode, 0, 6);
            editor.Controls.Add(LabelField("Harga jual (Rp)"), 0, 7); txtHarga = Field(); editor.Controls.Add(txtHarga, 0, 8);
            editor.Controls.Add(LabelField("Stok tersedia"), 0, 9); txtStok = Field(); editor.Controls.Add(txtStok, 0, 10);
            var aksi = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.LeftToRight, WrapContents = true, Padding = new Padding(0, 8, 0, 0) };
            aksi.Controls.Add(Tombol("Produk Baru", delegate { BersihkanFormProduk(); }, 105));
            aksi.Controls.Add(Tombol("Simpan", delegate { SimpanProduk(); }, 82, true));
            aksi.Controls.Add(Tombol("Hapus", delegate { HapusProduk(); }, 72));
            aksi.Controls.Add(Tombol("Ekspor CSV", delegate { EksporProduk(); }, 100));
            editor.Controls.Add(aksi, 0, 11);
            layout.Controls.Add(editor, 1, 0);
            page.Controls.Add(layout);
            return page;
        }

        private TabPage BuatHalamanRiwayat()
        {
            var page = Halaman("Riwayat & Laporan");
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3 };
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 43F));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            layout.Controls.Add(new Label { Text = "Riwayat Penjualan", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 15F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
            var kontrol = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.LeftToRight, WrapContents = false };
            txtCariRiwayat = new TextBox { Width = 300, PlaceholderText = "Cari kode transaksi / kasir", Margin = new Padding(0, 6, 10, 0) };
            txtCariRiwayat.TextChanged += delegate { MuatRiwayat(); };
            kontrol.Controls.Add(txtCariRiwayat);
            kontrol.Controls.Add(Tombol("Ekspor Laporan CSV", delegate { EksporRiwayat(); }, 170));
            kontrol.Controls.Add(new Label { Text = "Klik dua kali transaksi untuk melihat struk.", AutoSize = true, ForeColor = Color.DimGray, Padding = new Padding(10, 8, 0, 0) });
            layout.Controls.Add(kontrol, 0, 1);
            gridRiwayat = BuatGrid();
            gridRiwayat.CellDoubleClick += delegate { TampilkanStrukTerpilih(); };
            layout.Controls.Add(gridRiwayat, 0, 2);
            page.Controls.Add(layout);
            return page;
        }

        private DataGridView BuatGrid()
        {
            var grid = new DataGridView
            {
                Dock = DockStyle.Fill,
                ReadOnly = true,
                AllowUserToAddRows = false,
                AllowUserToDeleteRows = false,
                AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill,
                SelectionMode = DataGridViewSelectionMode.FullRowSelect,
                MultiSelect = false,
                RowHeadersVisible = false,
                BackgroundColor = Color.White,
                BorderStyle = BorderStyle.FixedSingle,
                GridColor = Color.FromArgb(230, 234, 239),
                EnableHeadersVisualStyles = false
            };
            grid.ColumnHeadersDefaultCellStyle.BackColor = Color.FromArgb(235, 240, 246);
            grid.ColumnHeadersDefaultCellStyle.ForeColor = Color.FromArgb(35, 55, 80);
            grid.ColumnHeadersDefaultCellStyle.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            grid.DefaultCellStyle.SelectionBackColor = Color.FromArgb(218, 232, 249);
            grid.DefaultCellStyle.SelectionForeColor = Color.FromArgb(25, 45, 65);
            grid.RowTemplate.Height = 28;
            return grid;
        }

        private Button Tombol(string teks, Action aksi, int lebar, bool utama = false)
        {
            var b = new Button { Text = teks, Width = lebar, Height = 32, BackColor = utama ? Color.FromArgb(35, 75, 125) : Color.White, ForeColor = utama ? Color.White : Color.FromArgb(35, 75, 125), FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand, Margin = new Padding(4) };
            b.FlatAppearance.BorderColor = utama ? Color.FromArgb(35, 75, 125) : Color.FromArgb(190, 202, 216);
            b.Click += delegate { aksi(); };
            return b;
        }

        private Label LabelField(string teks) { return new Label { Text = teks, Dock = DockStyle.Fill, TextAlign = ContentAlignment.BottomLeft, ForeColor = Color.FromArgb(70, 80, 90) }; }
        private TextBox Field() { return new TextBox { Dock = DockStyle.Fill, Margin = new Padding(0, 2, 0, 4) }; }

        private void MuatSemuaData()
        {
            MuatKatalog();
            MuatKeranjang();
            MuatTabelProduk();
            MuatRiwayat();
            PerbaruiRingkasan();
        }

        private void MuatKatalog()
        {
            if (gridKatalog == null) return;
            var kata = txtCariProduk == null ? "" : txtCariProduk.Text.Trim();
            var daftar = produk.Where(p => p.Nama.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0 || p.Kategori.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0 || p.Barcode.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0).ToList();
            gridKatalog.DataSource = null;
            gridKatalog.DataSource = daftar.Select(p => new { p.Id, Produk = p.Nama, Kategori = p.Kategori, Harga = FormatUang(p.Harga), Stok = p.Stok, Barcode = p.Barcode }).ToList();
            SembunyikanKolom(gridKatalog, "Id");
        }

        private void MuatKeranjang()
        {
            if (gridKeranjang == null) return;
            gridKeranjang.DataSource = null;
            gridKeranjang.DataSource = keranjang.Select(k => new { Produk = k.Produk.Nama, Harga = FormatUang(k.Produk.Harga), Jumlah = k.Jumlah, Subtotal = FormatUang(k.Subtotal) }).ToList();
            decimal total = keranjang.Sum(k => k.Subtotal);
            lblSubtotal.Text = FormatUang(total);
            lblTotal.Text = FormatUang(total);
            HitungKembalian();
        }

        private void MuatTabelProduk()
        {
            if (gridProduk == null) return;
            var kata = txtCariKatalog == null ? "" : txtCariKatalog.Text.Trim();
            var daftar = produk.Where(p => p.Nama.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0 || p.Kategori.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0 || p.Barcode.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0).ToList();
            gridProduk.DataSource = null;
            gridProduk.DataSource = daftar.Select(p => new { p.Id, Produk = p.Nama, Kategori = p.Kategori, Barcode = p.Barcode, Harga = FormatUang(p.Harga), Stok = p.Stok }).ToList();
            SembunyikanKolom(gridProduk, "Id");
        }

        private void MuatRiwayat()
        {
            if (gridRiwayat == null) return;
            var kata = txtCariRiwayat == null ? "" : txtCariRiwayat.Text.Trim();
            gridRiwayat.DataSource = null;
            gridRiwayat.DataSource = penjualan.Where(p => p.Kode.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0 || p.Kasir.IndexOf(kata, StringComparison.OrdinalIgnoreCase) >= 0)
                .OrderByDescending(p => p.Waktu).Select(p => new { Kode = p.Kode, Waktu = p.Waktu.ToString("dd/MM/yyyy HH:mm"), Kasir = p.Kasir, Item = p.JumlahItem, Total = FormatUang(p.Total), Bayar = FormatUang(p.Bayar), Kembalian = FormatUang(p.Kembalian) }).ToList();
        }

        private void SembunyikanKolom(DataGridView grid, string kolom)
        {
            if (grid.Columns.Contains(kolom)) grid.Columns[kolom].Visible = false;
        }

        private void TambahPilihanKeKeranjang()
        {
            if (gridKatalog == null || gridKatalog.CurrentRow == null) return;
            int id = Convert.ToInt32(gridKatalog.CurrentRow.Cells["Id"].Value);
            Produk p = produk.FirstOrDefault(x => x.Id == id);
            if (p == null) return;
            int jumlah = Decimal.ToInt32(numJumlah.Value);
            BarisKeranjang baris = keranjang.FirstOrDefault(x => x.Produk.Id == id);
            int sudahAda = baris == null ? 0 : baris.Jumlah;
            if (p.Stok < sudahAda + jumlah)
            {
                MessageBox.Show("Stok " + p.Nama + " tidak mencukupi. Stok tersedia: " + p.Stok + ".", "Stok tidak cukup", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (baris == null) keranjang.Add(new BarisKeranjang { Produk = p, Jumlah = jumlah });
            else baris.Jumlah += jumlah;
            numJumlah.Value = 1;
            MuatKeranjang();
        }

        private void HapusBarisKeranjang()
        {
            if (gridKeranjang.CurrentRow == null || gridKeranjang.CurrentRow.Index < 0 || gridKeranjang.CurrentRow.Index >= keranjang.Count) return;
            keranjang.RemoveAt(gridKeranjang.CurrentRow.Index);
            MuatKeranjang();
        }

        private void KosongkanKeranjang()
        {
            keranjang.Clear();
            txtBayar.Clear();
            MuatKeranjang();
        }

        private void HitungKembalian()
        {
            if (lblKembalian == null || txtBayar == null) return;
            decimal bayar;
            if (!BacaNominal(txtBayar.Text, out bayar)) bayar = 0m;
            lblKembalian.Text = FormatUang(Math.Max(0m, bayar - keranjang.Sum(k => k.Subtotal)));
        }

        private void SelesaikanTransaksi()
        {
            if (keranjang.Count == 0)
            {
                MessageBox.Show("Keranjang masih kosong. Tambahkan produk terlebih dahulu.", "Transaksi", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            decimal total = keranjang.Sum(k => k.Subtotal), bayar;
            if (!BacaNominal(txtBayar.Text, out bayar) || bayar < total)
            {
                MessageBox.Show("Masukkan uang diterima yang valid dan minimal sebesar total belanja (" + FormatUang(total) + ").", "Pembayaran belum cukup", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                txtBayar.Focus();
                return;
            }
            foreach (BarisKeranjang item in keranjang)
            {
                if (item.Produk.Stok < item.Jumlah)
                {
                    MessageBox.Show("Stok " + item.Produk.Nama + " berubah dan tidak mencukupi. Periksa kembali keranjang.", "Stok berubah", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
            }
            DateTime waktu = DateTime.Now;
            string kode = "TRX" + waktu.ToString("yyyyMMddHHmmss") + "-" + (penjualan.Count + 1).ToString("000");
            string rincian = String.Join(Environment.NewLine, keranjang.Select(k => k.Produk.Nama + " x" + k.Jumlah + "  " + FormatUang(k.Subtotal)));
            foreach (BarisKeranjang item in keranjang) item.Produk.Stok -= item.Jumlah;
            var catatan = new BarisJual { Kode = kode, Waktu = waktu, Kasir = namaKasir, JumlahItem = keranjang.Sum(k => k.Jumlah), Total = total, Bayar = bayar, Kembalian = bayar - total, Rincian = rincian };
            penjualan.Add(catatan);
            MuatSemuaData();
            KosongkanKeranjang();
            MessageBox.Show(BuatStruk(catatan), "Transaksi berhasil", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private string BuatStruk(BarisJual p)
        {
            return "KASIRKU" + Environment.NewLine + "================================" + Environment.NewLine +
                "No: " + p.Kode + Environment.NewLine + "Tanggal: " + p.Waktu.ToString("dd/MM/yyyy HH:mm:ss") + Environment.NewLine + "Kasir: " + p.Kasir + Environment.NewLine +
                "--------------------------------" + Environment.NewLine + p.Rincian + Environment.NewLine + "--------------------------------" + Environment.NewLine +
                "Total      : " + FormatUang(p.Total) + Environment.NewLine + "Bayar      : " + FormatUang(p.Bayar) + Environment.NewLine + "Kembalian  : " + FormatUang(p.Kembalian) + Environment.NewLine +
                "================================" + Environment.NewLine + "Terima kasih telah berbelanja!";
        }

        private void TampilkanStrukTerpilih()
        {
            if (gridRiwayat.CurrentRow == null) return;
            string kode = Convert.ToString(gridRiwayat.CurrentRow.Cells["Kode"].Value);
            BarisJual p = penjualan.FirstOrDefault(x => x.Kode == kode);
            if (p != null) MessageBox.Show(BuatStruk(p), "Detail Transaksi", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private void PilihProdukUntukEdit()
        {
            if (gridProduk == null || gridProduk.CurrentRow == null || gridProduk.CurrentRow.Cells["Id"].Value == null) return;
            int id;
            if (!Int32.TryParse(Convert.ToString(gridProduk.CurrentRow.Cells["Id"].Value), out id)) return;
            Produk p = produk.FirstOrDefault(x => x.Id == id);
            if (p == null) return;
            idProdukTerpilih = p.Id;
            txtNama.Text = p.Nama;
            txtKategori.Text = p.Kategori;
            txtBarcode.Text = p.Barcode;
            txtHarga.Text = p.Harga.ToString("0.##", CultureInfo.InvariantCulture);
            txtStok.Text = p.Stok.ToString();
        }

        private void SimpanProduk()
        {
            string nama = txtNama.Text.Trim(), kategori = txtKategori.Text.Trim(), barcode = txtBarcode.Text.Trim();
            decimal harga; int stok;
            if (nama.Length == 0 || kategori.Length == 0 || !BacaNominal(txtHarga.Text, out harga) || harga <= 0 || !Int32.TryParse(txtStok.Text.Trim(), out stok) || stok < 0)
            {
                MessageBox.Show("Isi nama, kategori, harga lebih dari nol, dan stok berupa angka nol atau lebih.", "Data produk belum valid", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (barcode.Length > 0 && produk.Any(p => p.Barcode.Equals(barcode, StringComparison.OrdinalIgnoreCase) && (!idProdukTerpilih.HasValue || p.Id != idProdukTerpilih.Value)))
            {
                MessageBox.Show("Barcode tersebut sudah digunakan produk lain.", "Barcode duplikat", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            Produk item = idProdukTerpilih.HasValue ? produk.FirstOrDefault(p => p.Id == idProdukTerpilih.Value) : null;
            if (item == null)
            {
                item = new Produk { Id = idBerikutnya++ };
                produk.Add(item);
            }
            item.Nama = nama; item.Kategori = kategori; item.Barcode = barcode; item.Harga = harga; item.Stok = stok;
            BersihkanFormProduk();
            MuatSemuaData();
        }

        private void HapusProduk()
        {
            if (!idProdukTerpilih.HasValue) { MessageBox.Show("Pilih produk yang akan dihapus.", "Produk", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
            Produk p = produk.FirstOrDefault(x => x.Id == idProdukTerpilih.Value);
            if (p == null) return;
            if (keranjang.Any(k => k.Produk.Id == p.Id)) { MessageBox.Show("Produk masih ada di keranjang. Hapus dari keranjang sebelum menghapus produk.", "Produk sedang digunakan", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            if (MessageBox.Show("Hapus produk '" + p.Nama + "'?", "Konfirmasi", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            produk.Remove(p);
            BersihkanFormProduk();
            MuatSemuaData();
        }

        private void BersihkanFormProduk()
        {
            idProdukTerpilih = null;
            if (txtNama != null) txtNama.Clear();
            if (txtKategori != null) txtKategori.Clear();
            if (txtBarcode != null) txtBarcode.Clear();
            if (txtHarga != null) txtHarga.Clear();
            if (txtStok != null) txtStok.Clear();
            if (gridProduk != null) gridProduk.ClearSelection();
        }

        private void PerbaruiRingkasan()
        {
            if (lblPenjualanHariIni == null) return;
            DateTime hariIni = DateTime.Today;
            var hari = penjualan.Where(p => p.Waktu.Date == hariIni).ToList();
            lblPenjualanHariIni.Text = FormatUang(hari.Sum(p => p.Total)) + "\nPenjualan hari ini";
            lblTransaksiHariIni.Text = hari.Count.ToString() + "\nTransaksi hari ini";
            lblProdukAktif.Text = produk.Count.ToString() + "\nProduk terdaftar";
            lblStokMenipis.Text = produk.Count(p => p.Stok <= 5).ToString() + "\nProduk stok menipis (≤5)";
        }

        private bool BacaNominal(string teks, out decimal nilai)
        {
            teks = (teks ?? "").Trim().Replace("Rp", "").Replace("rp", "").Replace(" ", "");
            return Decimal.TryParse(teks, NumberStyles.Number, budaya, out nilai) || Decimal.TryParse(teks, NumberStyles.Number, CultureInfo.InvariantCulture, out nilai);
        }

        private string FormatUang(decimal nilai) { return nilai.ToString("C0", budaya); }

        private void EksporProduk()
        {
            using (var dialog = new SaveFileDialog { Filter = "CSV (*.csv)|*.csv", FileName = "produk-kasir.csv", Title = "Ekspor daftar produk" })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                using (var writer = new StreamWriter(dialog.FileName, false, new UTF8Encoding(true)))
                {
                    writer.WriteLine("ID;Nama;Kategori;Barcode;Harga;Stok");
                    foreach (Produk p in produk) writer.WriteLine(p.Id + ";" + Csv(p.Nama) + ";" + Csv(p.Kategori) + ";" + Csv(p.Barcode) + ";" + p.Harga.ToString(CultureInfo.InvariantCulture) + ";" + p.Stok);
                }
                MessageBox.Show("Daftar produk berhasil diekspor.", "Ekspor selesai", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private void EksporRiwayat()
        {
            using (var dialog = new SaveFileDialog { Filter = "CSV (*.csv)|*.csv", FileName = "laporan-penjualan.csv", Title = "Ekspor laporan penjualan" })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                using (var writer = new StreamWriter(dialog.FileName, false, new UTF8Encoding(true)))
                {
                    writer.WriteLine("Kode;Waktu;Kasir;Jumlah Item;Total;Bayar;Kembalian;Rincian");
                    foreach (BarisJual p in penjualan.OrderBy(p => p.Waktu)) writer.WriteLine(Csv(p.Kode) + ";" + Csv(p.Waktu.ToString("yyyy-MM-dd HH:mm:ss")) + ";" + Csv(p.Kasir) + ";" + p.JumlahItem + ";" + p.Total.ToString(CultureInfo.InvariantCulture) + ";" + p.Bayar.ToString(CultureInfo.InvariantCulture) + ";" + p.Kembalian.ToString(CultureInfo.InvariantCulture) + ";" + Csv(p.Rincian));
                }
                MessageBox.Show("Laporan penjualan berhasil diekspor.", "Ekspor selesai", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private string Csv(string nilai) { return "\"" + (nilai ?? "").Replace("\"", "\"\"").Replace("\r", " ").Replace("\n", " ") + "\""; }
    }
}
