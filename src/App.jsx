import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownToLine, ArrowRight, BarChart3, Check, CircleHelp,
  ClipboardList, CreditCard, LayoutDashboard, LogOut, Minus, Package, Plus, Search,
  ShoppingBag, ShoppingCart, Trash2, TrendingUp, Wallet, X,
} from 'lucide-react'

const initialProducts = [
  { id: 1, name: 'Buku Tulis 38 Lembar', category: 'Alat Tulis', barcode: '899100100001', price: 4500, stock: 45 },
  { id: 2, name: 'Pulpen Hitam', category: 'Alat Tulis', barcode: '899100100002', price: 3000, stock: 60 },
  { id: 3, name: 'Pensil 2B', category: 'Alat Tulis', barcode: '899100100003', price: 2500, stock: 35 },
  { id: 4, name: 'Penghapus', category: 'Alat Tulis', barcode: '899100100004', price: 2000, stock: 28 },
  { id: 5, name: 'Air Mineral 600 ml', category: 'Minuman', barcode: '899100100005', price: 4000, stock: 24 },
  { id: 6, name: 'Snack', category: 'Makanan', barcode: '899100100006', price: 2500, stock: 18 },
]

const rupiah = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0)
const dateTime = (value) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const dateKey = (value) => new Date(value).toLocaleDateString('en-CA')
const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""').replace(/[\r\n]/g, ' ')}"`
const csv = (headers, rows) => [headers.join(';'), ...rows.map((row) => row.map((cell) => typeof cell === 'number' ? String(cell) : csvCell(cell)).join(';'))].join('\r\n')

function IconButton({ children, onClick, title, className = '' }) {
  return <button type="button" className={`icon-button ${className}`} onClick={onClick} title={title} aria-label={title}>{children}</button>
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const submit = (event) => {
    event.preventDefault()
    if (!username.trim() || !password) return setError('Username dan password tidak boleh kosong.')
    if (username.trim() !== 'admin') { setError('Username salah.'); setUsername(''); return }
    if (password !== '12345') { setError('Password salah.'); setPassword(''); return }
    onLogin(username.trim())
  }
  return <main className="login-page">
    <div className="login-visual"><div className="brand-mark large"><ShoppingBag size={25} /></div><div className="login-copy"><span className="eyebrow">SISTEM KASIR TOKO</span><h1>Belanja mudah,<br />usaha makin lancar.</h1><p>Kelola transaksi, stok, dan laporan penjualan dalam satu tempat.</p></div><div className="login-foot">KasirKu <span>•</span> Solusi kasir sederhana</div></div>
    <div className="login-panel"><form className="login-form" onSubmit={submit}><div className="brand-mark"><ShoppingBag size={21} /></div><div className="eyebrow">SELAMAT DATANG</div><h2>Masuk ke KasirKu</h2><p className="muted">Masukkan akun Anda untuk melanjutkan.</p><label>Username<input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Masukkan username" /></label><label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Masukkan password" /></label>{error && <div className="form-error">{error}</div>}<button className="button primary full" type="submit">Masuk <ArrowRight size={17} /></button><div className="login-hint"><CircleHelp size={15} /> Akun awal: <b>admin</b> / <b>12345</b></div></form></div>
  </main>
}

function App() {
  const [user, setUser] = useState('')
  const [page, setPage] = useState('Ringkasan')
  const [products, setProducts] = useState(initialProducts)
  const [sales, setSales] = useState([])
  const [cart, setCart] = useState([])
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState('')
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    window.kasirDesktop?.loadData().then((saved) => {
      if (saved) {
        setProducts(Array.isArray(saved.products) ? saved.products : initialProducts)
        setSales(Array.isArray(saved.sales) ? saved.sales : [])
      }
    }).catch(() => {}).finally(() => setReady(true))
  }, [])

  useEffect(() => {
    if (!ready || !window.kasirDesktop?.saveData) return
    window.kasirDesktop.saveData({ products, sales }).catch(() => setNotice('Data belum berhasil disimpan.'))
  }, [products, sales, ready])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  const totalToday = useMemo(() => sales.filter((sale) => dateKey(sale.date) === dateKey(new Date())).reduce((sum, sale) => sum + sale.total, 0), [sales])
  const salesToday = useMemo(() => sales.filter((sale) => dateKey(sale.date) === dateKey(new Date())), [sales])
  const total = cart.reduce((sum, line) => sum + line.price * line.quantity, 0)
  const nav = [
    { name: 'Ringkasan', icon: LayoutDashboard }, { name: 'Transaksi', icon: ShoppingCart },
    { name: 'Produk & Stok', icon: Package }, { name: 'Riwayat & Laporan', icon: ClipboardList },
  ]

  const addToCart = (product, quantity = 1) => {
    const inCart = cart.find((line) => line.id === product.id)?.quantity || 0
    if (product.stock < inCart + quantity) return setNotice(`Stok ${product.name} tidak mencukupi.`)
    setCart((current) => current.some((line) => line.id === product.id)
      ? current.map((line) => line.id === product.id ? { ...line, quantity: line.quantity + quantity } : line)
      : [...current, { id: product.id, name: product.name, price: product.price, quantity }])
  }

  const checkout = (paid) => {
    if (!cart.length) { setNotice('Keranjang masih kosong. Tambahkan produk terlebih dahulu.'); return false }
    if (!Number.isFinite(paid) || paid < total) { setNotice(`Uang diterima minimal ${rupiah(total)}.`); return false }
    const now = new Date()
    const code = `TRX${now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${String(sales.length + 1).padStart(3, '0')}`
    const sale = { code, date: now.toISOString(), cashier: user || 'Admin', itemCount: cart.reduce((sum, line) => sum + line.quantity, 0), total, paid, change: paid - total, items: cart.map((line) => ({ ...line, subtotal: line.price * line.quantity })) }
    setProducts((current) => current.map((product) => {
      const line = cart.find((entry) => entry.id === product.id)
      return line ? { ...product, stock: product.stock - line.quantity } : product
    }))
    setSales((current) => [sale, ...current])
    setCart([])
    setNotice('Transaksi berhasil disimpan.')
    setDetail(sale)
    return true
  }

  const exportProducts = async () => {
    const content = csv(['ID', 'Nama', 'Kategori', 'Barcode', 'Harga', 'Stok'], products.map((p) => [p.id, p.name, p.category, p.barcode, p.price, p.stock]))
    if (await window.kasirDesktop?.exportCsv({ filename: 'produk-kasir.csv', content })) setNotice('Daftar produk berhasil diekspor.')
  }

  const exportSales = async () => {
    const content = csv(['Kode', 'Waktu', 'Kasir', 'Jumlah Item', 'Total', 'Bayar', 'Kembalian', 'Rincian'], [...sales].reverse().map((s) => [s.code, dateTime(s.date), s.cashier, s.itemCount, s.total, s.paid, s.change, s.items.map((item) => `${item.name} x${item.quantity}`).join(', ')]))
    if (await window.kasirDesktop?.exportCsv({ filename: 'laporan-penjualan.csv', content })) setNotice('Laporan penjualan berhasil diekspor.')
  }

  if (!ready) return <div className="loading"><div className="brand-mark"><ShoppingBag size={20} /></div><span>Menyiapkan KasirKu...</span></div>
  if (!user) return <Login onLogin={setUser} />

  return <div className="app-shell">
    <aside className="sidebar"><div className="sidebar-brand"><div className="brand-mark"><ShoppingBag size={20} /></div><div><strong>KasirKu</strong><small>POINT OF SALE</small></div></div><div className="nav-caption">MENU UTAMA</div><nav>{nav.map(({ name, icon: Icon }) => <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => setPage(name)}><Icon size={18} strokeWidth={1.8} /><span>{name}</span>{page === name && <span className="nav-indicator" />}</button>)}</nav><div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={18} /></div><b>Butuh bantuan?</b><span>Kelola toko Anda dengan mudah.</span></div><button className="user-card" onClick={() => { setUser(''); setPage('Ringkasan') }}><div className="avatar">{user.slice(0, 1).toUpperCase()}</div><div className="user-name"><b>{user}</b><span>Administrator</span></div><LogOut size={17} /></button></div></aside>
    <main className="main-area"><header className="topbar"><div className="breadcrumb">KasirKu <span>/</span> <b>{page}</b></div><div className="topbar-right"><span className="status-dot" /> Data tersimpan otomatis <div className="top-avatar">{user.slice(0, 1).toUpperCase()}</div></div></header>
      <div className="content">
        {page === 'Ringkasan' && <Dashboard products={products} sales={sales} today={salesToday} totalToday={totalToday} setPage={setPage} />}
        {page === 'Transaksi' && <Transaction products={products} cart={cart} total={total} addToCart={addToCart} setCart={setCart} onCheckout={checkout} />}
        {page === 'Produk & Stok' && <Products products={products} setProducts={setProducts} onExport={exportProducts} notify={setNotice} />}
        {page === 'Riwayat & Laporan' && <History sales={sales} onExport={exportSales} onDetail={setDetail} />}
      </div>
    </main>
    {notice && <div className="toast"><span className="toast-check"><Check size={15} /></span>{notice}<IconButton title="Tutup" onClick={() => setNotice('')}><X size={15} /></IconButton></div>}
    {detail && <Receipt sale={detail} onClose={() => setDetail(null)} />}
  </div>
}

function PageHeading({ eyebrow, title, subtitle, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</div>
}

function Metric({ icon: Icon, label, value, hint, color }) {
  return <div className="metric-card"><div className={`metric-icon ${color}`}><Icon size={20} /></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-hint">{hint}</div></div>
}

function Dashboard({ products, sales, today, totalToday, setPage }) {
  const lowStock = products.filter((p) => p.stock <= 5)
  const recent = sales.slice(0, 5)
  return <><PageHeading eyebrow="DASHBOARD" title="Ringkasan toko" subtitle="Pantau aktivitas dan performa tokomu hari ini." action={<div className="date-chip">◷ &nbsp;{new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date())}</div>} />
    <section className="metrics-grid"><Metric icon={Wallet} label="Penjualan hari ini" value={rupiah(totalToday)} hint="Total pendapatan hari ini" color="blue" /><Metric icon={CreditCard} label="Transaksi hari ini" value={today.length} hint="Transaksi berhasil" color="green" /><Metric icon={Package} label="Produk terdaftar" value={products.length} hint="Produk dalam katalog" color="orange" /><Metric icon={TrendingUp} label="Stok menipis" value={lowStock.length} hint="Produk dengan stok ≤ 5" color="red" /></section>
    <section className="dashboard-grid"><div className="panel recent-panel"><div className="panel-heading"><div><h3>Transaksi terbaru</h3><p>Aktivitas penjualan terakhir</p></div><button className="text-button" onClick={() => setPage('Riwayat & Laporan')}>Lihat semua <ArrowRight size={15} /></button></div>{recent.length ? <div className="table-wrap"><table><thead><tr><th>KODE TRANSAKSI</th><th>WAKTU</th><th>KASIR</th><th>TOTAL</th><th>STATUS</th></tr></thead><tbody>{recent.map((s) => <tr key={s.code}><td className="strong">{s.code}</td><td>{dateTime(s.date)}</td><td>{s.cashier}</td><td className="strong">{rupiah(s.total)}</td><td><span className="badge success">Selesai</span></td></tr>)}</tbody></table></div> : <Empty icon={BarChart3} title="Belum ada transaksi" subtitle="Transaksi yang berhasil akan muncul di sini." />}</div>
      <div className="panel quick-panel"><div className="panel-heading"><div><h3>Akses cepat</h3><p>Mulai pekerjaanmu</p></div></div><button className="quick-action" onClick={() => setPage('Transaksi')}><span className="quick-icon blue"><ShoppingCart size={18} /></span><span><b>Buat transaksi</b><small>Catat penjualan baru</small></span><ArrowRight size={16} /></button><button className="quick-action" onClick={() => setPage('Produk & Stok')}><span className="quick-icon orange"><Package size={18} /></span><span><b>Kelola produk</b><small>Atur katalog dan stok</small></span><ArrowRight size={16} /></button><button className="quick-action" onClick={() => setPage('Riwayat & Laporan')}><span className="quick-icon green"><ClipboardList size={18} /></span><span><b>Lihat laporan</b><small>Periksa riwayat penjualan</small></span><ArrowRight size={16} /></button><div className="stock-note"><span className="status-dot orange-dot" />{lowStock.length ? `${lowStock.length} produk perlu diperiksa stoknya.` : 'Semua stok produk dalam kondisi baik.'}</div></div></section>
  </>
}

function Empty({ icon: Icon, title, subtitle }) {
  return <div className="empty"><span><Icon size={22} /></span><b>{title}</b><small>{subtitle}</small></div>
}

function Transaction({ products, cart, total, addToCart, setCart, onCheckout }) {
  const [query, setQuery] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [paid, setPaid] = useState('')
  const filtered = products.filter((p) => `${p.name} ${p.category} ${p.barcode}`.toLowerCase().includes(query.toLowerCase()))
  const change = Math.max(0, (Number(paid.replace(/[^0-9]/g, '')) || 0) - total)
  const pay = () => { if (onCheckout(Number(paid.replace(/[^0-9]/g, ''))) === true) setPaid('') }
  return <><PageHeading eyebrow="POINT OF SALE" title="Transaksi baru" subtitle="Pilih produk, masukkan pembayaran, lalu selesaikan transaksi." />
    <div className="transaction-layout"><section className="panel catalog-panel"><div className="section-title"><div><h3>Pilih produk</h3><p>{filtered.length} produk tersedia</p></div><div className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari produk atau barcode..." /></div></div><div className="product-cards">{filtered.map((p) => <button className="product-card" key={p.id} onClick={() => addToCart(p, quantity)}><span className="product-thumb">{p.category === 'Minuman' ? '🥤' : p.category === 'Makanan' ? '🍪' : '✏️'}</span><span className="product-category">{p.category}</span><b>{p.name}</b><span className="product-price">{rupiah(p.price)}</span><span className={`product-stock ${p.stock <= 5 ? 'low' : ''}`}>Stok {p.stock}</span><span className="add-product"><Plus size={17} /></span></button>)}</div>{!filtered.length && <Empty icon={Search} title="Produk tidak ditemukan" subtitle="Coba kata kunci lainnya." />}</section>
      <section className="panel cart-panel"><div className="section-title cart-title"><div><h3>Keranjang</h3><p>{cart.reduce((sum, line) => sum + line.quantity, 0)} item dipilih</p></div><span className="cart-bag"><ShoppingCart size={18} /></span></div><div className="cart-items">{cart.length ? cart.map((line) => <div className="cart-line" key={line.id}><span className="cart-line-thumb">{line.name.toLowerCase().includes('air') ? '🥤' : '📦'}</span><div className="cart-line-info"><b>{line.name}</b><small>{rupiah(line.price)} / item</small><div className="quantity-control"><button onClick={() => setCart((c) => c.map((x) => x.id === line.id ? { ...x, quantity: x.quantity - 1 } : x).filter((x) => x.quantity > 0))}><Minus size={13} /></button><span>{line.quantity}</span><button onClick={() => { const p = products.find((x) => x.id === line.id); if (line.quantity >= p.stock) return; setCart((c) => c.map((x) => x.id === line.id ? { ...x, quantity: x.quantity + 1 } : x)) }}><Plus size={13} /></button></div></div><div className="cart-line-end"><b>{rupiah(line.price * line.quantity)}</b><IconButton title="Hapus item" onClick={() => setCart((c) => c.filter((x) => x.id !== line.id))}><Trash2 size={15} /></IconButton></div></div>) : <Empty icon={ShoppingCart} title="Keranjang masih kosong" subtitle="Pilih produk untuk memulai transaksi." />}</div><div className="cart-footer"><div className="subtotal-row"><span>Subtotal</span><b>{rupiah(total)}</b></div><div className="subtotal-row total-row"><span>Total pembayaran</span><b>{rupiah(total)}</b></div><label className="payment-label">Uang diterima<div className="money-input"><span>Rp</span><input inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^0-9]/g, ''))} placeholder="0" /></div></label><div className="subtotal-row change-row"><span>Kembalian</span><b>{rupiah(change)}</b></div><div className="payment-actions"><button className="button secondary" onClick={() => { setCart([]); setPaid('') }}>Kosongkan</button><button className="button primary" onClick={pay}>Bayar & lihat struk <ArrowRight size={16} /></button></div></div></section></div>
    <div className="quantity-picker"><span>Jumlah saat menambahkan</span><button onClick={() => setQuantity((q) => Math.max(1, q - 1))}><Minus size={14} /></button><b>{quantity}</b><button onClick={() => setQuantity((q) => q + 1)}><Plus size={14} /></button></div>
  </>
}

function Products({ products, setProducts, onExport, notify }) {
  const blank = { name: '', category: '', barcode: '', price: '', stock: '' }
  const [form, setForm] = useState(blank)
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  const filtered = products.filter((p) => `${p.name} ${p.category} ${p.barcode}`.toLowerCase().includes(query.toLowerCase()))
  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const edit = (product) => { setSelected(product.id); setForm({ name: product.name, category: product.category, barcode: product.barcode, price: String(product.price), stock: String(product.stock) }) }
  const reset = () => { setSelected(null); setForm(blank) }
  const save = (event) => {
    event.preventDefault()
    const price = Number(form.price.replace(/[^0-9]/g, '')), stock = Number(form.stock)
    if (!form.name.trim() || !form.category.trim() || !price || !form.stock.trim() || !Number.isInteger(stock) || stock < 0) return notify('Isi nama, kategori, harga valid, dan stok nol atau lebih.')
    if (form.barcode.trim() && products.some((p) => p.barcode.toLowerCase() === form.barcode.trim().toLowerCase() && p.id !== selected)) return notify('Barcode tersebut sudah digunakan produk lain.')
    if (selected) setProducts((list) => list.map((p) => p.id === selected ? { ...p, ...form, name: form.name.trim(), category: form.category.trim(), barcode: form.barcode.trim(), price, stock } : p))
    else setProducts((list) => [...list, { ...form, id: Math.max(0, ...list.map((p) => p.id)) + 1, name: form.name.trim(), category: form.category.trim(), barcode: form.barcode.trim(), price, stock }])
    reset(); notify('Produk berhasil disimpan.')
  }
  const remove = () => {
    if (!selected) return notify('Pilih produk yang akan dihapus.')
    const product = products.find((p) => p.id === selected)
    if (window.confirm(`Hapus produk “${product.name}”?`)) { setProducts((list) => list.filter((p) => p.id !== selected)); reset(); notify('Produk berhasil dihapus.') }
  }
  return <><PageHeading eyebrow="INVENTARIS" title="Produk & stok" subtitle="Kelola katalog barang, harga jual, dan ketersediaan stok." action={<button className="button secondary" onClick={onExport}><ArrowDownToLine size={16} /> Ekspor CSV</button>} />
    <div className="products-layout"><section className="panel inventory-panel"><div className="section-title"><div><h3>Daftar produk <span className="count-pill">{products.length}</span></h3><p>Pilih produk untuk mengubah detailnya.</p></div><div className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari produk..." /></div></div><div className="table-wrap"><table><thead><tr><th>PRODUK</th><th>KATEGORI</th><th>BARCODE</th><th>HARGA</th><th>STOK</th></tr></thead><tbody>{filtered.map((p) => <tr key={p.id} className={selected === p.id ? 'selected-row' : ''} onClick={() => edit(p)}><td><div className="product-cell"><span className="small-product-icon">{p.category === 'Minuman' ? '🥤' : p.category === 'Makanan' ? '🍪' : '✏️'}</span><b>{p.name}</b></div></td><td>{p.category}</td><td className="muted">{p.barcode || '—'}</td><td className="strong">{rupiah(p.price)}</td><td><span className={`stock-pill ${p.stock <= 5 ? 'warning' : ''}`}>{p.stock} unit</span></td></tr>)}</tbody></table>{!filtered.length && <Empty icon={Package} title="Belum ada produk" subtitle="Ubah kata kunci atau tambahkan produk baru." />}</div></section>
      <form className="panel product-form" onSubmit={save}><div className="form-heading"><span className="form-icon"><Package size={19} /></span><div><h3>{selected ? 'Ubah produk' : 'Produk baru'}</h3><p>{selected ? 'Perbarui informasi produk.' : 'Tambahkan barang ke katalog.'}</p></div></div><label>Nama produk<input value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="Contoh: Buku tulis" /></label><label>Kategori<input value={form.category} onChange={(e) => setField('category', e.target.value)} placeholder="Contoh: Alat Tulis" /></label><label>Barcode / kode<input value={form.barcode} onChange={(e) => setField('barcode', e.target.value)} placeholder="Masukkan kode produk" /></label><div className="form-two"><label>Harga jual<input inputMode="numeric" value={form.price} onChange={(e) => setField('price', e.target.value.replace(/[^0-9]/g, ''))} placeholder="0" /></label><label>Stok<input inputMode="numeric" value={form.stock} onChange={(e) => setField('stock', e.target.value.replace(/[^0-9]/g, ''))} placeholder="0" /></label></div><div className="form-actions"><button type="button" className="button secondary" onClick={reset}>Produk baru</button><button type="submit" className="button primary"><Check size={16} /> Simpan</button>{selected && <IconButton title="Hapus produk" className="danger-icon" onClick={remove}><Trash2 size={17} /></IconButton>}</div></form></div>
  </>
}

function History({ sales, onExport, onDetail }) {
  const [query, setQuery] = useState('')
  const filtered = sales.filter((s) => `${s.code} ${s.cashier}`.toLowerCase().includes(query.toLowerCase()))
  const revenue = sales.reduce((sum, sale) => sum + sale.total, 0)
  return <><PageHeading eyebrow="LAPORAN" title="Riwayat penjualan" subtitle="Tinjau transaksi dan ekspor data penjualan tokomu." action={<button className="button secondary" onClick={onExport}><ArrowDownToLine size={16} /> Ekspor laporan</button>} />
    <div className="history-summary"><div><span className="summary-icon blue"><ClipboardList size={18} /></span><div><small>Total transaksi</small><b>{sales.length}</b></div></div><div><span className="summary-icon green"><Wallet size={18} /></span><div><small>Total penjualan</small><b>{rupiah(revenue)}</b></div></div><div><span className="summary-icon orange"><ShoppingBag size={18} /></span><div><small>Item terjual</small><b>{sales.reduce((sum, sale) => sum + sale.itemCount, 0)}</b></div></div></div>
    <section className="panel history-panel"><div className="section-title"><div><h3>Semua transaksi</h3><p>Klik baris transaksi untuk melihat struk.</p></div><div className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari kode atau kasir..." /></div></div><div className="table-wrap"><table><thead><tr><th>KODE TRANSAKSI</th><th>TANGGAL & WAKTU</th><th>KASIR</th><th>JUMLAH ITEM</th><th>TOTAL</th><th>STATUS</th></tr></thead><tbody>{filtered.map((s) => <tr className="click-row" key={s.code} onClick={() => onDetail(s)}><td className="strong">{s.code}</td><td>{dateTime(s.date)}</td><td>{s.cashier}</td><td>{s.itemCount} item</td><td className="strong">{rupiah(s.total)}</td><td><span className="badge success">Selesai</span></td></tr>)}</tbody></table>{!filtered.length && <Empty icon={ClipboardList} title="Belum ada riwayat" subtitle="Transaksi yang selesai akan tercatat di sini." />}</div></section>
  </>
}

function Receipt({ sale, onClose }) {
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}><div className="receipt-modal"><div className="receipt-head"><span className="receipt-check"><Check size={22} /></span><h2>Transaksi berhasil</h2><p>Pembayaran telah diterima dan tersimpan.</p><IconButton title="Tutup" className="receipt-close" onClick={onClose}><X size={18} /></IconButton></div><div className="receipt-body"><div className="receipt-store"><div className="brand-mark"><ShoppingBag size={18} /></div><b>KASIRKU</b></div><div className="receipt-meta"><span>No. transaksi<b>{sale.code}</b></span><span>Tanggal<b>{dateTime(sale.date)}</b></span><span>Kasir<b>{sale.cashier}</b></span></div><div className="receipt-items">{sale.items.map((item) => <div key={item.id}><span>{item.name}<small>{item.quantity} × {rupiah(item.price)}</small></span><b>{rupiah(item.subtotal)}</b></div>)}</div><div className="receipt-totals"><span>Total<b>{rupiah(sale.total)}</b></span><span>Bayar<b>{rupiah(sale.paid)}</b></span><span>Kembalian<b>{rupiah(sale.change)}</b></span></div><div className="receipt-thanks">Terima kasih telah berbelanja!</div></div><button className="button primary full" onClick={() => window.print()}><ArrowDownToLine size={16} /> Cetak struk</button></div></div>
}

export default App
