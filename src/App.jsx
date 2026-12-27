import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight, BarChart3, CalendarDays, Check, CheckCircle2,
  ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck, ClipboardList, CreditCard,
  FileSpreadsheet, FileText, HardDriveDownload, LayoutDashboard, LogOut, Plus, Printer,
  Download, Pencil, RefreshCw, ScanLine, Search, ShieldCheck, Smartphone, Trash2, Users, Wallet, Wrench, X,
} from 'lucide-react'
import {
  calculateDepositSettlement, calculateDiscountedRentalPrice, calculateLateFee, calculateFixedPackagePrice,
  calculateRentalDays, calculateRentalPrice,
  calculateProratedLateFee, calculateRentalExtension, daysLate, minutesLate, rentalPackages,
  calculateRentalMinutes, scheduleContains, schedulesOverlap,
} from '../shared/rental-domain.js'
import { extractImeiFromBarcode } from '../shared/imei-scan.js'

const money = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0)
const localDate = (date = new Date()) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
const plusDays = (value, days) => {
  const date = new Date(`${value}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const dateLabel = (value) => value
  ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value.slice(0, 10)}T00:00:00.000Z`))
  : '—'
const dateTimeLabel = (value) => value
  ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '—'
const localDateTime = (date = new Date()) => `${localDate(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
const addLocalMinutes = (value, minutes) => {
  const date = new Date(`${value}:00.000Z`)
  if (!Number.isFinite(date.getTime())) return ''
  date.setUTCMinutes(date.getUTCMinutes() + minutes)
  return `${date.toISOString().slice(0, 10)}T${date.toISOString().slice(11, 16)}`
}
const paymentLabels = { cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS', card: 'Kartu' }
const periodLabels = Object.fromEntries(Object.entries(rentalPackages).map(([key, value]) => [key, value.label]))
const legacyPeriodLabels = { day: 'Hari', week: 'Minggu', month: 'Bulan' }
const deviceLabels = { available: 'Tersedia', reserved: 'Dipesan', rented: 'Disewa', overdue: 'Terlambat', damaged: 'Rusak', lost: 'Hilang', maintenance: 'Maintenance' }
const conditionLabels = { good: 'Baik', minor_damage: 'Lecet ringan', damaged: 'Rusak', lost: 'Hilang' }
const rentalLabels = { active: 'Berjalan', returned: 'Dikembalikan', cancelled: 'Dibatalkan' }
const returnDeviceLabels = { available: 'Tersedia', maintenance: 'Maintenance', damaged: 'Rusak', lost: 'Hilang' }
const paymentKindLabels = { rent: 'Sewa', late_fee: 'Denda', damage_fee: 'Kerusakan' }
const hasAdminAccess = (role) => role === 'admin' || role === 'super_admin'
const roleLabel = (role) => role === 'super_admin' ? 'Super admin' : role === 'admin' ? 'Admin' : 'Kasir'
const rentalScheduleLabel = (rental) => rental.schedule_mode === 'time'
  ? `${dateTimeLabel(rental.start_at)} – ${dateTimeLabel(rental.due_at)}`
  : `${dateLabel(rental.start_date)} – ${dateLabel(rental.due_date)}`
const rentalDurationLabel = (rental) => {
  if (rental.rental_package === 'multi_day') {
    const days = Math.floor(rental.duration_minutes / 1440)
    const remainingMinutes = rental.duration_minutes % 1440
    const remainingHours = Math.floor(remainingMinutes / 60)
    return `${days} hari${remainingHours ? ` ${remainingHours} jam` : ''}${remainingMinutes % 60 ? ` ${remainingMinutes % 60} menit` : ''}`
  }
  if (rental.rental_package && rentalPackages[rental.rental_package]?.durationMinutes === rental.duration_minutes) {
    return periodLabels[rental.rental_package]
  }
  if (rental.schedule_mode !== 'time') return `${rental.duration_days} hari`
  const days = Math.floor(rental.duration_minutes / 1440)
  const remainingMinutes = rental.duration_minutes % 1440
  const remainingHours = Math.floor(remainingMinutes / 60)
  return days
    ? `${days} hari${remainingHours ? ` ${remainingHours} jam` : ''}${remainingMinutes % 60 ? ` ${remainingMinutes % 60} menit` : ''}`
    : `${Math.floor(rental.duration_minutes / 60)} jam${rental.duration_minutes % 60 ? ` ${rental.duration_minutes % 60} menit` : ''}`
}
const rentalPeriodLabel = (rental) => rental.rental_package === 'multi_day'
  ? 'Harian'
  : rental.rental_package && rentalPackages[rental.rental_package]?.durationMinutes === rental.duration_minutes
  ? periodLabels[rental.rental_package]
  : rental.rental_package
  ? 'Diperpanjang'
  : rental.billing_interval_minutes === 360
  ? '6 Jam'
  : rental.rental_type === 'hourly' ? 'Jam' : legacyPeriodLabels[rental.rate_period]
const rentalStatus = (rental) => rental.overdue
  ? 'overdue'
  : rental.status === 'active' && (rental.start_at ? rental.start_at > localDateTime() : rental.start_date > localDate())
    ? 'reserved'
    : rental.status

async function openAttachment(token, name, notify) {
  try {
    await window.rentalApi.openAttachment({ token, name })
  } catch (error) {
    notify(error.message || 'Lampiran tidak dapat dibuka.')
  }
}

function TextField({ label, className = '', ...props }) {
  return <label className={`field ${className}`}>{label}<input {...props} /></label>
}

function SelectField({ label, options, className = '', ...props }) {
  return <label className={`field ${className}`}>{label}<select {...props}>{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
}

function TextAreaField({ label, className = '', ...props }) {
  return <label className={`field ${className}`}>{label}<textarea {...props} /></label>
}

function PageHeading({ eyebrow, title, subtitle, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>
}

function EmptyState({ title, subtitle }) {
  return <div className="empty-state"><Smartphone size={25} /><b>{title}</b><span>{subtitle}</span></div>
}

function BarcodeScanner({ onScan, onClose }) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let controls
    import('@zxing/browser').then(({ BrowserMultiFormatReader }) => {
      if (!active) return undefined
      const reader = new BrowserMultiFormatReader()
      return reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
        if (!result || !active) return
        active = false
        controls?.stop()
        onScan(result.getText())
        onClose()
      })
    }).then((scanControls) => {
      controls = scanControls
      if (!active) controls?.stop()
    }).catch((reason) => {
      if (!active) return
      setError(reason.name === 'NotAllowedError'
        ? 'Izin kamera ditolak. Izinkan akses kamera untuk Aumi Sewa iPhone, lalu coba lagi.'
        : reason.name === 'NotFoundError'
          ? 'Kamera tidak ditemukan. Sambungkan webcam atau masukkan IMEI secara manual.'
          : reason.message || 'Kamera tidak dapat dibuka.')
    })
    return () => {
      active = false
      controls?.stop()
    }
  }, [onClose, onScan])

  return <div className="modal-backdrop scanner-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="receipt-modal scanner-modal" role="dialog" aria-modal="true" aria-labelledby="scanner-title">
      <div className="receipt-heading"><div><ScanLine size={19} /><span><b id="scanner-title">Pindai IMEI / barcode</b><small>Arahkan label IMEI ke kamera</small></span></div><button className="icon-button" aria-label="Tutup pemindai" onClick={onClose}><X size={18} /></button></div>
      <video ref={videoRef} className="scanner-video" autoPlay muted playsInline />
      {error && <div className="form-error scanner-error" role="alert">{error}</div>}
      <p className="scanner-hint">Hasil pindai akan mengisi IMEI setelah format dan digit pemeriksaannya valid. Periksa kembali sebelum menyimpan.</p>
      <div className="button-row"><button className="button secondary" onClick={onClose}>Tutup pemindai</button></div>
    </section>
  </div>
}

function StatusBadge({ value, label }) {
  return <span className={`badge badge-${value}`}>{label || deviceLabels[value] || rentalLabels[value] || value}</span>
}

function LoginPanel({ setupRequired, recoveryMode, onAuthenticated }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [recoveryComplete, setRecoveryComplete] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if ((setupRequired || recoveryMode) && password !== confirmPassword) {
      setError('Konfirmasi password tidak sama.')
      return
    }
    setBusy(true)
    try {
      if (recoveryMode) {
        await window.rentalApi.resetAdminPassword({ username, password })
        setRecoveryComplete(true)
        return
      }
      const session = setupRequired
        ? await window.rentalApi.setupAdmin({ username, password })
        : await window.rentalApi.login({ username, password })
      await onAuthenticated(session)
    } catch (reason) {
      setError(reason.message || 'Tidak dapat memproses login.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="auth-page">
    <section className="auth-visual">
      <div className="brand-lockup"><span className="brand-icon"><Smartphone size={22} /></span><span><b>Aumi Sewa iPhone</b><small>IPHONE RENTAL MANAGER</small></span></div>
      <div className="auth-copy"><span className="eyebrow">MANAJEMEN PENYEWAAN</span><h1>Kelola unit,<br />pelanggan, dan sewa<br />dengan lebih rapi.</h1><p>Data pelanggan, serah terima, pembayaran, dan jadwal kembali tersimpan dalam satu aplikasi lokal.</p></div>
      <div className="auth-foot">Database SQLite lokal <span>•</span> Akses berbasis peran</div>
    </section>
    <section className="auth-panel"><form className="auth-form" onSubmit={submit}>
      <span className="brand-icon"><ShieldCheck size={21} /></span><div className="eyebrow">{recoveryMode ? 'PEMULIHAN LOKAL' : setupRequired ? 'PENYIAPAN PERTAMA' : 'SELAMAT DATANG KEMBALI'}</div>
      <h2>{recoveryMode ? recoveryComplete ? 'Pemulihan selesai' : 'Atur ulang akun admin' : setupRequired ? 'Buat akun super admin' : 'Masuk ke Aumi Sewa iPhone'}</h2>
      <p className="muted">{recoveryMode
        ? recoveryComplete
          ? 'Tutup aplikasi, lalu buka Aumi Sewa iPhone secara normal dan masuk dengan username serta password baru.'
          : 'Mode pemulihan hanya mengubah akun admin pertama. Data penyewaan dan lampiran tidak dihapus.'
        : setupRequired ? 'Akun ini menjadi super admin pertama. Simpan password dengan aman.' : 'Gunakan akun super admin, admin, atau kasir yang telah dibuat.'}</p>
      {!recoveryComplete && <>
        <TextField label={recoveryMode ? 'Username admin baru' : 'Username'} autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required minLength={3} maxLength={32} autoFocus />
        <TextField label={recoveryMode ? 'Password baru' : 'Password'} type="password" autoComplete={setupRequired || recoveryMode ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={setupRequired || recoveryMode ? 10 : 1} maxLength={200} />
        {(setupRequired || recoveryMode) && <TextField label="Ulangi password baru" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required minLength={10} maxLength={200} />}
      </>}
      {error && <div className="form-error" role="alert">{error}</div>}
      {recoveryComplete
        ? <button className="button secondary full" type="button" onClick={() => window.close()}>Tutup aplikasi</button>
        : <button className="button primary full" disabled={busy}>{busy ? 'Memproses…' : recoveryMode ? 'Reset akun admin' : setupRequired ? 'Buat akun super admin' : 'Masuk'} <ArrowRight size={16} /></button>}
      {(setupRequired || recoveryMode) && !recoveryComplete && <p className="security-hint"><CircleHelp size={15} /> Password minimum 10 karakter dan disimpan sebagai hash.</p>}
    </form></section>
  </main>
}

function Metric({ icon: Icon, label, value, hint, color }) {
  return <article className="metric-card"><span className={`metric-icon ${color}`}><Icon size={19} /></span><span className="metric-label">{label}</span><b>{value}</b><small>{hint}</small></article>
}

function Dashboard({ data, onPage, onSelectRental }) {
  const today = localDate()
  const active = data.rentals.filter((rental) => rental.status === 'active')
  const currentlyRented = active.filter((rental) => rental.start_at <= localDateTime())
  const dueToday = active.filter((rental) => rental.due_date === today && !rental.overdue)
  const overdue = active.filter((rental) => rental.overdue)
  const income = data.payments.filter((payment) => ['rent', 'late_fee', 'damage_fee'].includes(payment.kind)).reduce((sum, payment) => sum + payment.amount, 0)
    + data.returns.reduce((sum, record) => sum + record.deposit_deduction, 0)
  const available = data.devices.filter((device) => device.status === 'available').length
  const inMaintenance = data.devices.filter((device) => ['maintenance', 'damaged', 'lost'].includes(device.status)).length
  const recent = [...data.rentals].slice(0, 6)
  return <>
    <PageHeading eyebrow="DASHBOARD" title="Ringkasan penyewaan" subtitle="Pantau ketersediaan unit, jadwal kembali, dan pembayaran." action={<span className="date-chip">{dateLabel(today)}</span>} />
    <section className="metrics-grid">
      <Metric icon={Smartphone} label="Unit tersedia" value={available} hint={`${data.devices.length} unit aktif terdaftar`} color="blue" />
      <Metric icon={ClipboardList} label="Sedang disewa" value={currentlyRented.length} hint={`${overdue.length} penyewaan terlambat`} color="orange" />
      <Metric icon={CalendarDays} label="Jatuh tempo hari ini" value={dueToday.length} hint="Perlu tindak lanjut pengembalian" color="red" />
      <Metric icon={Wallet} label="Pendapatan tercatat" value={money(income)} hint="Sewa, denda, dan kerusakan" color="green" />
      <Metric icon={Wrench} label="Rusak / maintenance" value={inMaintenance} hint="Unit tidak dapat disewakan" color="slate" />
    </section>
    <section className="dashboard-columns">
      <div className="panel"><div className="panel-heading"><div><h2>Jadwal perlu perhatian</h2><p>Jatuh tempo hari ini dan penyewaan terlambat</p></div><button className="text-button" onClick={() => onPage('Pengembalian')}>Proses pengembalian <ArrowRight size={15} /></button></div>
        {overdue.length + dueToday.length ? <div className="table-scroll"><table><thead><tr><th>TRANSAKSI</th><th>PELANGGAN</th><th>UNIT</th><th>JATUH TEMPO</th><th>STATUS</th></tr></thead><tbody>{[...overdue, ...dueToday].map((rental) => <tr key={rental.id} className="clickable-row" onClick={() => onSelectRental(rental)}><td className="strong">{rental.code}</td><td>{rental.customer?.full_name}</td><td>{rental.items[0]?.model} · {rental.items[0]?.imei}</td><td>{rental.schedule_mode === 'time' ? dateTimeLabel(rental.due_at) : dateLabel(rental.due_date)}</td><td><StatusBadge value={rental.overdue ? 'overdue' : 'rented'} label={rental.overdue ? 'Terlambat' : 'Hari ini'} /></td></tr>)}</tbody></table></div> : <EmptyState title="Tidak ada pengembalian mendesak" subtitle="Jadwal aktif akan muncul di sini." />}
      </div>
      <div className="panel dashboard-shortcuts"><div className="panel-heading"><div><h2>Akses cepat</h2><p>Mulai pekerjaan</p></div></div>
        <button className="shortcut" onClick={() => onPage('Sewa Baru')}><span className="shortcut-icon blue"><Plus size={18} /></span><span><b>Buat transaksi sewa</b><small>Pilih pelanggan, unit, dan tanggal</small></span><ArrowRight size={15} /></button>
        <button className="shortcut" onClick={() => onPage('Pelanggan')}><span className="shortcut-icon green"><Users size={18} /></span><span><b>Data pelanggan</b><small>Identitas dan riwayat sewa</small></span><ArrowRight size={15} /></button>
        <button className="shortcut" onClick={() => onPage('Kalender')}><span className="shortcut-icon orange"><CalendarDays size={18} /></span><span><b>Lihat kalender</b><small>Reservasi dan jadwal kembali</small></span><ArrowRight size={15} /></button>
      </div>
    </section>
    <section className="panel table-panel"><div className="panel-heading"><div><h2>Transaksi terbaru</h2><p>Riwayat penyewaan terkini</p></div><button className="text-button" onClick={() => onPage('Riwayat & Laporan')}>Lihat laporan <ArrowRight size={15} /></button></div>
      {recent.length ? <div className="table-scroll"><table><thead><tr><th>KODE</th><th>PELANGGAN</th><th>UNIT</th><th>PERIODE</th><th>TOTAL SEWA</th><th>STATUS</th></tr></thead><tbody>{recent.map((rental) => <tr key={rental.id} className="clickable-row" onClick={() => onSelectRental(rental)}><td className="strong">{rental.code}</td><td>{rental.customer?.full_name}</td><td>{rental.items[0]?.model} · {rental.items[0]?.imei}</td><td>{rentalScheduleLabel(rental)}</td><td>{money(rental.rent_total)}</td><td><StatusBadge value={rentalStatus(rental)} /></td></tr>)}</tbody></table></div> : <EmptyState title="Belum ada transaksi sewa" subtitle="Buat transaksi pertama untuk mulai mencatat penyewaan." />}
    </section>
  </>
}

function Devices({ data, execute, token, busy }) {
  const blank = { model: '', capacity_gb: '128', color: '', imei: '', serial_number: '', condition: 'good', battery_health: '100', rate_day: '', rate_hour: '', rate_six_hour: '', rate_twelve_hour: '', rate_week: '0', rate_month: '0', accessories: '', base_status: 'available', notes: '' }
  const [form, setForm] = useState(blank)
  const [selectedId, setSelectedId] = useState(null)
  const [query, setQuery] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [scanError, setScanError] = useState('')
  const filtered = data.devices.filter((device) => `${device.model} ${device.color} ${device.imei} ${device.serial_number}`.toLowerCase().includes(query.toLowerCase()))
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const handleBarcodeScan = useCallback((contents) => {
    const imei = extractImeiFromBarcode(contents)
    if (!imei) {
      setScanError('Barcode tidak berisi IMEI 15 digit yang valid. Pindai label IMEI atau masukkan manual.')
      return
    }
    if (data.devices.some((device) => device.id !== selectedId && device.imei === imei)) {
      setScanError('IMEI hasil pindai sudah terdaftar pada unit lain.')
      return
    }
    setForm((current) => ({ ...current, imei }))
    setScanError('')
  }, [data.devices, selectedId])
  const closeScanner = useCallback(() => setScannerOpen(false), [])
  const select = (device) => {
    setSelectedId(device.id)
    setForm({ ...device, capacity_gb: String(device.capacity_gb), battery_health: String(device.battery_health), rate_day: String(device.rate_day), rate_hour: String(device.rate_hour), rate_six_hour: String(device.rate_six_hour), rate_twelve_hour: String(device.rate_twelve_hour), rate_week: String(device.rate_week), rate_month: String(device.rate_month) })
    setScanError('')
  }
  const reset = () => { setSelectedId(null); setForm(blank); setScanError('') }
  const submit = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.saveDevice({ token, device: { ...form, id: selectedId, capacity_gb: Number(form.capacity_gb), battery_health: Number(form.battery_health), rate_day: Number(form.rate_day), rate_hour: Number(form.rate_hour), rate_six_hour: Number(form.rate_six_hour), rate_twelve_hour: Number(form.rate_twelve_hour), rate_week: Number(form.rate_week), rate_month: Number(form.rate_month) } }), 'Data unit berhasil disimpan.')
    if (saved !== null) reset()
  }
  const archive = async () => {
    if (!selectedId || !window.confirm('Arsipkan unit terpilih? Riwayat sewa tetap tersimpan.')) return
    const saved = await execute(() => window.rentalApi.archiveDevice({ token, id: selectedId }), 'Unit berhasil diarsipkan.')
    if (saved !== null) reset()
  }
  return <>
    <PageHeading eyebrow="INVENTARIS" title="Unit iPhone" subtitle="Lacak setiap perangkat berdasarkan IMEI, kondisi, tarif, dan aksesori." />
    <div className="management-grid">
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Daftar unit <span className="count-pill">{filtered.length}</span></h2><p>Pilih unit untuk melihat atau mengubah datanya.</p></div><div className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari model, warna, IMEI…" /></div></div>
        <div className="table-scroll"><table><thead><tr><th>MODEL / IMEI</th><th>KAPASITAS & WARNA</th><th>BATERAI</th><th>TARIF PAKET</th><th>STATUS</th></tr></thead><tbody>{filtered.map((device) => <tr key={device.id} className={`clickable-row ${selectedId === device.id ? 'selected-row' : ''}`} onClick={() => select(device)}><td><b>{device.model}</b><small>{device.imei}</small></td><td>{device.capacity_gb} GB · {device.color}</td><td>{device.battery_health}%</td><td>{money(device.rate_hour)} / 1 jam<small>{money(device.rate_six_hour)} / 6 jam · {money(device.rate_twelve_hour)} / 12 jam · {money(device.rate_day)} / 24 jam</small></td><td><StatusBadge value={device.status} /></td></tr>)}</tbody></table></div>
        {!filtered.length && <EmptyState title="Belum ada unit iPhone" subtitle="Tambahkan unit dan IMEI melalui formulir." />}
      </section>
      <form className="panel form-panel" onSubmit={submit}><div className="panel-heading"><div><h2>{selectedId ? 'Ubah unit' : 'Tambah unit iPhone'}</h2><p>IMEI harus unik untuk setiap unit.</p></div><Smartphone size={20} /></div>
        <div className="form-grid two">
          <TextField label="Model" value={form.model} onChange={(event) => update('model', event.target.value)} placeholder="iPhone 13 Pro" required maxLength={80} />
          <TextField label="Kapasitas (GB)" type="number" min="1" value={form.capacity_gb} onChange={(event) => update('capacity_gb', event.target.value)} required />
          <TextField label="Warna" value={form.color} onChange={(event) => update('color', event.target.value)} placeholder="Graphite" required maxLength={60} />
          <div className="imei-entry"><TextField label="IMEI" value={form.imei} onChange={(event) => { update('imei', event.target.value); setScanError('') }} required maxLength={40} /><button type="button" className="button secondary" onClick={() => { setScanError(''); setScannerOpen(true) }}><ScanLine size={15} /> Pindai barcode</button></div>
          <TextField label="Nomor seri" value={form.serial_number} onChange={(event) => update('serial_number', event.target.value)} maxLength={80} />
          <TextField label="Kesehatan baterai (%)" type="number" min="1" max="100" value={form.battery_health} onChange={(event) => update('battery_health', event.target.value)} required />
          <SelectField label="Kondisi" value={form.condition} onChange={(event) => update('condition', event.target.value)} options={Object.entries(conditionLabels).filter(([key]) => key !== 'lost')} />
          <SelectField label="Status dasar" value={form.base_status} onChange={(event) => update('base_status', event.target.value)} options={Object.entries(returnDeviceLabels)} />
        </div>
        <div className="form-section-title">Tarif sewa (rupiah)</div>
        <div className="form-grid two">
          <TextField label="Tarif paket 1 jam" type="number" min="0" value={form.rate_hour} onChange={(event) => update('rate_hour', event.target.value)} required />
          <TextField label="Tarif paket 6 jam" type="number" min="0" value={form.rate_six_hour} onChange={(event) => update('rate_six_hour', event.target.value)} required />
          <TextField label="Tarif paket 12 jam" type="number" min="0" value={form.rate_twelve_hour} onChange={(event) => update('rate_twelve_hour', event.target.value)} required />
          <TextField label="Tarif paket 24 jam" type="number" min="0" value={form.rate_day} onChange={(event) => update('rate_day', event.target.value)} required />
        </div>
        <TextField label="Aksesori yang disertakan" value={form.accessories} onChange={(event) => update('accessories', event.target.value)} placeholder="Charger, kabel, case" maxLength={500} />
        <TextAreaField label="Catatan unit" value={form.notes} onChange={(event) => update('notes', event.target.value)} rows="2" maxLength={1000} />
        {scanError && <div className="form-error" role="alert">{scanError}</div>}
        <div className="form-actions"><button type="button" className="button secondary" onClick={reset}>Form baru</button><button className="button primary" disabled={busy}><Check size={15} /> Simpan unit</button>{selectedId && <button type="button" className="button danger-outline" onClick={archive} disabled={busy}><Trash2 size={15} /> Arsipkan</button>}</div>
      </form>
    </div>
    {scannerOpen && <BarcodeScanner onScan={handleBarcodeScan} onClose={closeScanner} />}
  </>
}

function Customers({ data, execute, token, notify, busy }) {
  const blank = { full_name: '', identity_number: '', phone: '', address: '', emergency_contact: '', identity_photo: '', identity_photo_label: '', status: 'active' }
  const [form, setForm] = useState(blank)
  const [selectedId, setSelectedId] = useState(null)
  const [query, setQuery] = useState('')
  const filtered = data.customers.filter((customer) => `${customer.full_name} ${customer.identity_number} ${customer.phone}`.toLowerCase().includes(query.toLowerCase()))
  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const select = (customer) => { setSelectedId(customer.id); setForm({ ...customer }) }
  const reset = () => { setSelectedId(null); setForm(blank) }
  const choosePhoto = async () => {
    try {
      const file = await window.rentalApi.chooseAttachment({ token, kind: 'identity' })
      if (file) setForm((current) => ({ ...current, identity_photo: file.storedName, identity_photo_label: file.originalName }))
    } catch (error) { notify(error.message || 'Dokumen identitas tidak dapat dipilih.') }
  }
  const submit = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.saveCustomer({ token, customer: { ...form, id: selectedId } }), 'Data pelanggan berhasil disimpan.')
    if (saved !== null) reset()
  }
  const archive = async () => {
    if (!selectedId || !window.confirm('Arsipkan pelanggan terpilih? Riwayat penyewaan tetap disimpan.')) return
    const saved = await execute(() => window.rentalApi.archiveCustomer({ token, id: selectedId }), 'Pelanggan berhasil diarsipkan.')
    if (saved !== null) reset()
  }
  return <>
    <PageHeading eyebrow="PELANGGAN" title="Data pelanggan" subtitle="Kelola identitas penyewa, kontak darurat, dokumen, dan riwayat transaksinya." />
    <div className="management-grid">
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Pelanggan <span className="count-pill">{filtered.length}</span></h2><p>Pilih pelanggan untuk mengubah data atau melihat riwayat sewa.</p></div><div className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nama, identitas, telepon…" /></div></div>
        <div className="table-scroll"><table><thead><tr><th>NAMA / IDENTITAS</th><th>TELEPON</th><th>SEWA</th><th>STATUS</th></tr></thead><tbody>{filtered.map((customer) => {
          const history = data.rentals.filter((rental) => rental.customer_id === customer.id)
          return <tr key={customer.id} className={`clickable-row ${selectedId === customer.id ? 'selected-row' : ''}`} onClick={() => select(customer)}><td><b>{customer.full_name}</b><small>{customer.identity_number}</small></td><td>{customer.phone}</td><td>{history.length}</td><td><StatusBadge value={customer.status} label={customer.status === 'active' ? 'Aktif' : 'Diblokir'} /></td></tr>
        })}</tbody></table></div>
        {!filtered.length && <EmptyState title="Belum ada pelanggan" subtitle="Tambahkan pelanggan untuk membuat transaksi sewa." />}
        {selectedId && <div className="customer-history"><h3>Riwayat sewa — {form.full_name}</h3>        {data.rentals.filter((rental) => rental.customer_id === selectedId).length
          ? data.rentals.filter((rental) => rental.customer_id === selectedId).map((rental) => <div key={rental.id}><b>{rental.code}</b><span>{rental.items[0]?.model} · {rentalScheduleLabel(rental)}</span><StatusBadge value={rental.status} /></div>)
          : <p className="muted">Belum ada riwayat penyewaan.</p>}</div>}
      </section>
      <form className="panel form-panel" onSubmit={submit}><div className="panel-heading"><div><h2>{selectedId ? 'Ubah pelanggan' : 'Tambah pelanggan'}</h2><p>Batasi akses dokumen identitas ke petugas berwenang.</p></div><Users size={20} /></div>
        <TextField label="Nama lengkap" value={form.full_name} onChange={(event) => setField('full_name', event.target.value)} required maxLength={120} />
        <TextField label="Nomor KTP / identitas" value={form.identity_number} onChange={(event) => setField('identity_number', event.target.value)} required maxLength={60} />
        <TextField label="Telepon / WhatsApp" value={form.phone} onChange={(event) => setField('phone', event.target.value)} required maxLength={40} />
        <TextAreaField label="Alamat" value={form.address} onChange={(event) => setField('address', event.target.value)} rows="2" maxLength={500} />
        <TextField label="Kontak darurat (nama & nomor)" value={form.emergency_contact} onChange={(event) => setField('emergency_contact', event.target.value)} maxLength={120} />
        <SelectField label="Status pelanggan" value={form.status} onChange={(event) => setField('status', event.target.value)} options={ [['active', 'Aktif'], ['blocked', 'Diblokir']] } />
        <div className="attachment-control"><span>{form.identity_photo_label || 'Dokumen identitas belum dilampirkan'}</span><button type="button" className="button secondary" onClick={choosePhoto}>Pilih dokumen</button>{form.identity_photo && <button type="button" className="text-button" onClick={() => openAttachment(token, form.identity_photo, notify)}>Buka</button>}</div>
        <div className="form-actions"><button type="button" className="button secondary" onClick={reset}>Form baru</button><button className="button primary" disabled={busy}><Check size={15} /> Simpan pelanggan</button>{selectedId && <button type="button" className="button danger-outline" onClick={archive} disabled={busy}><Trash2 size={15} /> Arsipkan</button>}</div>
      </form>
    </div>
  </>
}

function isDeviceFree(data, deviceId, start, end, ignoreReservationId = null, scheduleMode = 'all_day') {
  if (!start || !end || (scheduleMode === 'time' ? end <= start : end.slice(0, 10) < start.slice(0, 10))) return false
  const device = data.devices.find((item) => item.id === Number(deviceId))
  if (!device || device.base_status !== 'available') return false
  const rentalConflict = data.rentals.some((rental) => rental.status === 'active'
    && rental.items.some((item) => item.device_id === device.id)
    && schedulesOverlap(start, end, scheduleMode, rental.start_at, rental.due_at, rental.schedule_mode))
  const reservationConflict = data.reservations.some((reservation) => reservation.status === 'confirmed'
    && reservation.id !== ignoreReservationId && reservation.device_id === device.id
    && schedulesOverlap(start, end, scheduleMode, reservation.start_at, reservation.end_at, reservation.schedule_mode))
  return !rentalConflict && !reservationConflict
}

function UnitOption({ device }) {
  return <>{device.model} · {device.capacity_gb} GB · {device.color} · IMEI {device.imei} ({device.battery_health}% baterai)</>
}

function NewRental({ data, execute, token, role, busy, onSelectRental, notify, prefill, onComplete }) {
  const [customerId, setCustomerId] = useState(prefill ? String(prefill.customer_id) : '')
  const initialCustomer = data.customerLookup.find((customer) => customer.id === prefill?.customer_id)
  const [identityNumber, setIdentityNumber] = useState(initialCustomer?.identity_number || '')
  const [customerLookupMessage, setCustomerLookupMessage] = useState(initialCustomer ? `${initialCustomer.full_name} · ${initialCustomer.phone}` : '')
  const [customerDialogOpen, setCustomerDialogOpen] = useState(false)
  const [customerDraft, setCustomerDraft] = useState({ full_name: '', phone: '', address: '', emergency_contact: '' })
  const [deviceId, setDeviceId] = useState(prefill ? String(prefill.device_id) : '')
  const [reservationId, setReservationId] = useState(prefill?.id || null)
  const [startAt, setStartAt] = useState(prefill?.schedule_mode === 'time'
    ? prefill.start_at
    : prefill ? `${prefill.start_date}T00:00` : localDateTime())
  const [period, setPeriod] = useState(() => {
    if (!prefill) return 'one_hour'
    if (prefill.schedule_mode !== 'time') return 'twenty_four_hour'
    const minutes = calculateRentalMinutes(prefill.start_at, prefill.end_at)
    return Object.entries(rentalPackages).find(([, item]) => item.durationMinutes === minutes)?.[0] || 'one_hour'
  })
  const [multiDayCount, setMultiDayCount] = useState('2')
  const [paymentMode, setPaymentMode] = useState('')
  const [partialPayment, setPartialPayment] = useState('')
  const [discountAmount, setDiscountAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [notes, setNotes] = useState('')
  const [filterQuery, setFilterQuery] = useState('')
  const selectedDevice = data.devices.find((device) => device.id === Number(deviceId))
  const scheduleMode = 'time'
  const isMultiDay = period === 'multi_day'
  const numberOfDays = Number(multiDayCount)
  const durationMinutes = isMultiDay
    ? Number.isSafeInteger(numberOfDays) ? numberOfDays * 1440 : 0
    : rentalPackages[period].durationMinutes
  const dueAt = addLocalMinutes(startAt, durationMinutes)
  const startDate = startAt.slice(0, 10)
  const dueDate = dueAt.slice(0, 10)
  const validRange = Boolean(startAt && dueAt && dueAt > startAt)
  const available = validRange
    ? data.devices.filter((device) => isDeviceFree(data, device.id, startAt, dueAt, reservationId, scheduleMode))
    : []
  const selectedAvailable = available.some((device) => device.id === selectedDevice?.id)
  const searchResults = available.filter((device) => `${device.model} ${device.imei} ${device.color}`.toLowerCase().includes(filterQuery.toLowerCase()))
  const rate = selectedDevice ? selectedDevice[isMultiDay ? 'rate_day' : rentalPackages[period].rateField] : 0
  const subtotal = validRange && rate > 0
    ? isMultiDay ? calculateRentalPrice(numberOfDays, 'day', rate) : calculateFixedPackagePrice(durationMinutes, rentalPackages[period].durationMinutes, rate)
    : 0
  const discount = Number(discountAmount) || 0
  const discountValid = Number.isSafeInteger(discount) && discount >= 0 && discount <= subtotal
  const total = discountValid ? calculateDiscountedRentalPrice(subtotal, discount) : 0
  const partialPaymentValue = Number(partialPayment)
  const initialPayment = paymentMode === 'full' ? total : paymentMode === 'partial' ? partialPaymentValue : 0
  const paymentValid = paymentMode === 'full'
    ? total > 0
    : paymentMode === 'partial' && Number.isSafeInteger(partialPaymentValue) && partialPaymentValue > 0 && partialPaymentValue < total
  const balance = Math.max(0, total - initialPayment)
  const reservation = reservationId ? data.reservations.find((item) => item.id === reservationId) : null
  const reservationFits = !reservationId || Boolean(reservation && scheduleContains(
    reservation.start_at, reservation.end_at, reservation.schedule_mode, startAt, dueAt, scheduleMode,
  ))
  const reservationStartMin = prefill?.schedule_mode === 'time'
    ? prefill.start_at
    : prefill ? `${prefill.start_date}T00:00` : localDateTime()
  const currentDateTime = localDateTime()
  const updateCustomerDraft = (key, value) => setCustomerDraft((current) => ({ ...current, [key]: value }))
  const lookupCustomer = () => {
    const identity = identityNumber.trim()
    setCustomerId('')
    if (!/^\d{16}$/.test(identity)) {
      setCustomerLookupMessage('Masukkan NIK yang terdiri dari 16 angka.')
      return
    }
    const customer = data.customerLookup.find((item) => item.identity_number.replace(/\D/g, '') === identity)
    if (customer) {
      if (customer.status !== 'active') {
        setCustomerLookupMessage(`Pelanggan ${customer.status === 'blocked' ? 'diblokir' : 'diarsipkan'}; tidak dapat disewakan.`)
        return
      }
      setCustomerId(String(customer.id))
      setCustomerLookupMessage(`${customer.full_name} · ${customer.phone}`)
      return
    }
    setCustomerDraft({ full_name: '', phone: '', address: '', emergency_contact: '' })
    setCustomerDialogOpen(true)
    setCustomerLookupMessage('Pelanggan baru — lengkapi data diri.')
  }
  const createCustomer = async (event) => {
    event.preventDefault()
    const customer = await execute(() => window.rentalApi.createRentalCustomer({
      token,
      customer: { ...customerDraft, identity_number: identityNumber.trim() },
    }), 'Pelanggan berhasil ditambahkan.')
    if (!customer || typeof customer !== 'object') return
    setCustomerId(String(customer.id))
    setIdentityNumber(customer.identity_number)
    setCustomerLookupMessage(`${customer.full_name} · ${customer.phone}`)
    setCustomerDialogOpen(false)
  }
  const startMin = hasAdminAccess(role)
    ? prefill ? reservationStartMin : undefined
    : reservationStartMin > currentDateTime ? reservationStartMin : currentDateTime
  const startMax = prefill?.schedule_mode === 'time'
    ? prefill.end_at
    : prefill ? `${prefill.end_date}T23:59` : undefined
  const submit = async (event) => {
    event.preventDefault()
    const code = await execute(() => window.rentalApi.createRental({
      token,
      rental: {
        customer_id: Number(customerId), device_id: Number(deviceId), rental_package: period,
        start_date: startDate, due_date: dueDate, start_at: startAt, due_at: dueAt,
        discount_amount: discount, initial_payment_mode: paymentMode, initial_payment_amount: initialPayment,
        payment_method: method, agreement_notes: notes, reservation_id: reservationId,
      },
    }), 'Transaksi sewa berhasil dibuat.')
    if (typeof code === 'string') {
      try {
        const latest = await window.rentalApi.getData(token)
        const created = latest.rentals.find((rental) => rental.code === code)
        if (!created) throw new Error('Transaksi tersimpan, tetapi invoice tidak dapat dimuat ulang.')
        onSelectRental(created)
      } catch (error) {
        notify(error.message || 'Invoice transaksi tidak dapat dimuat.')
      }
      setDeviceId('')
      setPaymentMode('')
      setPartialPayment('')
      setDiscountAmount('')
      setNotes('')
      setReservationId(null)
      onComplete?.()
    }
  }
  return <>
    <PageHeading eyebrow="TRANSAKSI" title="Sewa baru" subtitle="Pilih paket jam atau sewa beberapa hari, lalu catat pembayaran awal lunas atau sebagian." />
    <div className="rental-layout">
      <form className="panel form-panel rental-form" onSubmit={submit}>
        <div className="panel-heading"><div><h2>Detail penyewaan</h2><p>Satu transaksi mencatat satu unit iPhone secara individual.</p></div><ClipboardCheck size={20} /></div>
        <div className="imei-entry">
          <TextField label="NIK pelanggan (16 angka)" inputMode="numeric" pattern="[0-9]{16}" maxLength="16" value={identityNumber} onChange={(event) => { setIdentityNumber(event.target.value.replace(/\D/g, '').slice(0, 16)); setCustomerId(''); setCustomerLookupMessage('') }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); lookupCustomer() } }} onBlur={lookupCustomer} required disabled={Boolean(reservationId)} />
          <button type="button" className="button secondary" onClick={lookupCustomer} disabled={Boolean(reservationId)}>Periksa NIK</button>
        </div>
        {customerLookupMessage && <div className={`quote-note ${customerId ? '' : 'customer-lookup-note'}`} role="status">{customerLookupMessage}</div>}
        <div className="search-box full-search"><Search size={16} /><input value={filterQuery} onChange={(event) => setFilterQuery(event.target.value)} placeholder="Cari unit berdasarkan model atau IMEI…" /></div>
        <SelectField label={`Unit tersedia pada jadwal (${searchResults.length})`} value={deviceId} onChange={(event) => setDeviceId(event.target.value)} required disabled={Boolean(reservationId)} options={[['', 'Pilih unit iPhone'], ...searchResults.map((device) => [String(device.id), `${device.model} ${device.capacity_gb} GB · ${device.color} · IMEI ${device.imei}`])]} />
        {selectedDevice && <div className="device-summary"><Smartphone size={18} /><div><b>{selectedDevice.model} · {selectedDevice.capacity_gb} GB · {selectedDevice.color}</b><span>IMEI {selectedDevice.imei} · Baterai {selectedDevice.battery_health}% · Aksesori: {selectedDevice.accessories || '—'}</span></div></div>}
        <div className="form-grid two">
          <TextField label="Mulai sewa (tanggal & jam)" type="datetime-local" min={startMin} max={startMax} value={startAt} onChange={(event) => setStartAt(event.target.value)} required />
          <TextField label="Jatuh tempo otomatis" type="datetime-local" value={dueAt} readOnly />
          <SelectField label="Paket sewa" value={period} onChange={(event) => setPeriod(event.target.value)} options={[...Object.entries(periodLabels), ['multi_day', 'Beberapa hari']]} />
          {isMultiDay && <TextField label="Jumlah hari" type="number" min="2" max="3650" step="1" value={multiDayCount} onChange={(event) => setMultiDayCount(event.target.value)} required />}
          <SelectField label="Metode pembayaran" value={method} onChange={(event) => setMethod(event.target.value)} options={Object.entries(paymentLabels)} />
          <SelectField label="Pembayaran awal" value={paymentMode} onChange={(event) => setPaymentMode(event.target.value)} required options={[['', 'Pilih status pembayaran'], ['full', 'Lunas'], ...(total > 1 ? [['partial', 'Sebagian']] : [])]} />
          {paymentMode === 'partial' && <TextField label={`Jumlah dibayar (maks. ${money(Math.max(0, total - 1))})`} type="number" min="1" max={Math.max(1, total - 1)} step="1" value={partialPayment} onChange={(event) => setPartialPayment(event.target.value)} required />}
          <TextField label="Potongan harga (Rp)" type="number" min="0" max={subtotal} step="1" value={discountAmount} onChange={(event) => setDiscountAmount(event.target.value)} />
        </div>
        {hasAdminAccess(role) && <div className="quote-note">Admin dapat mencatat waktu mulai sewa sebelum waktu sekarang. Kasir hanya dapat memilih waktu saat ini atau setelahnya.</div>}
        <TextAreaField label="Catatan perjanjian" value={notes} onChange={(event) => setNotes(event.target.value)} rows="3" maxLength={1500} placeholder="Syarat khusus, kelengkapan, atau catatan serah terima…" />
        {rate <= 0 && <div className="form-error" role="alert">Isi tarif paket {isMultiDay ? 'harian' : periodLabels[period].toLowerCase()} unit pada menu Unit iPhone sebelum melanjutkan.</div>}
        {isMultiDay && (!Number.isSafeInteger(numberOfDays) || numberOfDays < 2 || numberOfDays > 3650) && <div className="form-error" role="alert">Jumlah hari harus berupa bilangan bulat antara 2 dan 3.650.</div>}
        {!discountValid && <div className="form-error" role="alert">Potongan harus berupa rupiah bulat dan tidak boleh melebihi subtotal sewa.</div>}
        {!paymentValid && <div className="form-error" role="alert">Pilih pembayaran lunas atau masukkan jumlah pembayaran sebagian yang lebih kecil dari total sewa.</div>}
        {!reservationFits && <div className="form-error" role="alert">Jadwal paket tidak sesuai dengan rentang reservasi. Sesuaikan waktu mulai atau batalkan reservasi lama.</div>}
        <div className="form-actions"><button className="button primary" disabled={busy || !validRange || !discountValid || !paymentValid || !reservationFits || !selectedDevice || !selectedAvailable || !customerId || rate <= 0 || (isMultiDay && (!Number.isSafeInteger(numberOfDays) || numberOfDays < 2 || numberOfDays > 3650))}><Check size={15} /> Buat transaksi sewa</button></div>
      </form>
      <aside className="panel quote-panel"><div className="panel-heading"><div><h2>Ringkasan biaya</h2><p>Durasi paket dan jatuh tempo dihitung otomatis.</p></div><Wallet size={20} /></div>
        <div className="quote-row"><span>Durasi sewa</span><b>{isMultiDay ? `${numberOfDays} hari` : periodLabels[period]}</b></div>
        <div className="quote-row"><span>Waktu sewa</span><b>{dateTimeLabel(startAt)} – {dateTimeLabel(dueAt)}</b></div>
        <div className="quote-row"><span>{isMultiDay ? 'Tarif per hari' : 'Tarif paket'}</span><b>{money(rate)}</b></div>
        <div className="quote-row"><span>Subtotal sewa</span><b>{money(subtotal)}</b></div>
        <div className="quote-row"><span>Potongan harga</span><b>- {money(discountValid ? discount : 0)}</b></div>
        <div className="quote-row quote-total"><span>Total sewa</span><b>{money(total)}</b></div>
        <div className="quote-row"><span>Pembayaran awal</span><b>{money(initialPayment)}</b></div>
        <div className="quote-row"><span>Sisa pembayaran sewa</span><b>{money(balance)}</b></div>
        <div className="quote-note">Pembayaran awal dicatat satu kali. Sisa pembayaran dapat dilunasi dari riwayat transaksi.</div>
      </aside>
    </div>
    {customerDialogOpen && createPortal(<div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCustomerDialogOpen(false) }}>
      <section className="receipt-modal rental-edit-modal" role="dialog" aria-modal="true" aria-labelledby="new-customer-title">
        <div className="receipt-heading"><div><Users size={19} /><span><b id="new-customer-title">Pelanggan baru</b><small>NIK belum terdaftar. Lengkapi data diri untuk melanjutkan sewa.</small></span></div><button type="button" className="icon-button" aria-label="Tutup" onClick={() => setCustomerDialogOpen(false)}><X size={18} /></button></div>
        <form className="form-panel" onSubmit={createCustomer}>
          <TextField label="NIK" value={identityNumber} readOnly />
          <div className="form-grid two">
            <TextField label="Nama lengkap" value={customerDraft.full_name} onChange={(event) => updateCustomerDraft('full_name', event.target.value)} required maxLength={120} />
            <TextField label="Telepon / WhatsApp" value={customerDraft.phone} onChange={(event) => updateCustomerDraft('phone', event.target.value)} required maxLength={40} />
          </div>
          <TextAreaField label="Alamat" value={customerDraft.address} onChange={(event) => updateCustomerDraft('address', event.target.value)} rows="2" maxLength={500} />
          <TextField label="Kontak darurat (nama & nomor)" value={customerDraft.emergency_contact} onChange={(event) => updateCustomerDraft('emergency_contact', event.target.value)} maxLength={120} />
          <div className="form-actions"><button type="button" className="button secondary" onClick={() => setCustomerDialogOpen(false)}>Batal</button><button className="button primary" disabled={busy}><Check size={15} /> Simpan pelanggan</button></div>
        </form>
      </section>
    </div>, document.body)}
  </>
}

function RentalEditor({ rental, data, token, execute, busy, onClose }) {
  const isHourly = rental.schedule_mode === 'time'
  const rentalExtensions = data.rentalExtensions.filter((item) => item.rental_id === rental.id)
  const extensionMinutes = rentalExtensions.reduce((sum, item) => sum + item.added_minutes, 0)
  const extensionAmount = rentalExtensions.reduce((sum, item) => sum + item.amount, 0)
  const baseDurationMinutes = Math.max(0, rental.duration_minutes - extensionMinutes)
  const existingPackage = rental.rental_package === 'multi_day'
    ? 'multi_day'
    : rental.rental_package && rentalPackages[rental.rental_package]
      ? rental.rental_package
      : Object.entries(rentalPackages).find(([, item]) => item.durationMinutes === baseDurationMinutes)?.[0] || 'twenty_four_hour'
  const [customerId, setCustomerId] = useState(String(rental.customer_id))
  const [deviceId, setDeviceId] = useState(String(rental.items[0]?.device_id || ''))
  const [startAt, setStartAt] = useState(isHourly ? rental.start_at : rental.start_date)
  const [dueDate, setDueDate] = useState(rental.due_date)
  const [period, setPeriod] = useState(existingPackage)
  const [multiDayCount, setMultiDayCount] = useState(String(Math.max(2, Math.floor(baseDurationMinutes / 1440))))
  const [legacyRatePeriod, setLegacyRatePeriod] = useState(rental.rate_period)
  const [discount, setDiscount] = useState(String(rental.discount_amount || 0))
  const [method, setMethod] = useState(rental.payment_method)
  const [notes, setNotes] = useState(rental.agreement_notes || '')
  const selectedDevice = data.devices.find((device) => device.id === Number(deviceId))
  const isMultiDay = isHourly && period === 'multi_day'
  const dayCount = Number(multiDayCount)
  const baseMinutes = isMultiDay
    ? Number.isSafeInteger(dayCount) ? dayCount * 1440 : 0
    : isHourly ? rentalPackages[period].durationMinutes : 0
  const dueAt = isHourly
    ? addLocalMinutes(startAt, baseMinutes + extensionMinutes)
    : `${dueDate}T23:59`
  const startDate = isHourly ? startAt.slice(0, 10) : startAt
  const calculatedDueDate = isHourly ? dueAt.slice(0, 10) : dueDate
  const durationDays = startDate && calculatedDueDate && calculatedDueDate >= startDate
    ? calculateRentalDays(startDate, calculatedDueDate)
    : 0
  const rate = selectedDevice
    ? selectedDevice[isHourly ? isMultiDay ? 'rate_day' : rentalPackages[period].rateField : `rate_${legacyRatePeriod}`]
    : 0
  const baseSubtotal = isHourly
    ? isMultiDay ? Number.isSafeInteger(dayCount) && dayCount >= 2 && dayCount <= 3650 ? calculateRentalPrice(dayCount, 'day', rate) : 0 : rate
    : durationDays ? calculateRentalPrice(durationDays, legacyRatePeriod, rate) : 0
  const subtotal = baseSubtotal + extensionAmount
  const discountAmount = Number(discount)
  const total = subtotal - discountAmount
  const validForm = Boolean(
    customerId && selectedDevice && startAt && dueAt > startAt
    && (!isMultiDay || (Number.isSafeInteger(dayCount) && dayCount >= 2 && dayCount <= 3650))
    && Number.isSafeInteger(discountAmount) && discountAmount >= 0 && discountAmount <= subtotal
    && total >= rental.paidRent
  )

  const submit = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.updateRental({
      token,
      rental_id: rental.id,
      rental: {
        customer_id: Number(customerId),
        device_id: Number(deviceId),
        start_at: isHourly ? startAt : `${startAt}T00:00`,
        due_at: dueAt,
        start_date: startDate,
        due_date: calculatedDueDate,
        rental_package: isHourly ? period : null,
        rate_period: isHourly ? 'day' : legacyRatePeriod,
        discount_amount: discountAmount,
        payment_method: method,
        agreement_notes: notes,
      },
    }), 'Transaksi aktif berhasil diperbarui.')
    if (saved !== null) onClose()
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="receipt-modal rental-edit-modal" role="dialog" aria-modal="true" aria-labelledby="rental-edit-title">
      <div className="receipt-heading"><div><Pencil size={18} /><span><b id="rental-edit-title">Edit transaksi {rental.code}</b><small>Hanya transaksi yang masih berjalan</small></span></div><button className="icon-button" aria-label="Tutup edit transaksi" onClick={onClose}><X size={18} /></button></div>
      <form className="form-panel" onSubmit={submit}>
        <SelectField label="Pelanggan" value={customerId} onChange={(event) => setCustomerId(event.target.value)} required options={[
          ...data.customers.filter((customer) => customer.status === 'active' || customer.id === rental.customer_id).map((customer) => [String(customer.id), `${customer.full_name} · ${customer.phone}`]),
        ]} />
        <SelectField label="Unit iPhone" value={deviceId} onChange={(event) => setDeviceId(event.target.value)} required options={[
          ...data.devices.filter((device) => device.base_status === 'available' || device.id === rental.items[0]?.device_id).map((device) => [String(device.id), `${device.model} ${device.capacity_gb} GB · ${device.color} · IMEI ${device.imei}`]),
        ]} />
        <div className="form-grid two">
          <TextField label={isHourly ? 'Mulai sewa' : 'Tanggal mulai'} type={isHourly ? 'datetime-local' : 'date'} value={startAt} onChange={(event) => setStartAt(event.target.value)} required />
          {isHourly
            ? <TextField label="Jatuh tempo" type="datetime-local" value={dueAt} readOnly />
            : <TextField label="Tanggal jatuh tempo" type="date" min={startDate} value={dueDate} onChange={(event) => setDueDate(event.target.value)} required />}
          {isHourly
            ? <SelectField label="Paket sewa" value={period} onChange={(event) => setPeriod(event.target.value)} options={[...Object.entries(periodLabels), ['multi_day', 'Beberapa hari']]} />
            : <SelectField label="Periode tarif" value={legacyRatePeriod} onChange={(event) => setLegacyRatePeriod(event.target.value)} options={Object.entries(legacyPeriodLabels)} />}
          {isMultiDay && <TextField label="Jumlah hari" type="number" min="2" max="3650" step="1" value={multiDayCount} onChange={(event) => setMultiDayCount(event.target.value)} required />}
          <SelectField label="Metode pembayaran default" value={method} onChange={(event) => setMethod(event.target.value)} options={Object.entries(paymentLabels)} />
          <TextField label="Potongan harga (Rp)" type="number" min="0" max={subtotal} step="1" value={discount} onChange={(event) => setDiscount(event.target.value)} required />
        </div>
        <TextAreaField label="Catatan perjanjian" value={notes} onChange={(event) => setNotes(event.target.value)} rows="3" maxLength="1500" />
        <div className="quote-panel">
          <div className="quote-row"><span>{isHourly ? isMultiDay ? `${dayCount} hari · tarif harian` : 'Tarif paket' : `${durationDays} hari · tarif ${legacyPeriodLabels[legacyRatePeriod]?.toLowerCase()}`}</span><b>{money(baseSubtotal)}</b></div>
          {extensionAmount > 0 && <div className="quote-row"><span>Biaya perpanjangan sebelumnya</span><b>{money(extensionAmount)}</b></div>}
          <div className="quote-row"><span>Total sewa setelah potongan</span><b>{money(total)}</b></div>
          <div className="quote-row"><span>Telah dibayar (riwayat tidak diubah)</span><b>{money(rental.paidRent)}</b></div>
          <div className="quote-row"><span>Sisa sewa baru</span><b>{money(Math.max(0, total - rental.paidRent))}</b></div>
        </div>
        {total < rental.paidRent && <div className="form-error" role="alert">Total sewa tidak boleh lebih kecil dari pembayaran yang sudah tercatat.</div>}
        <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Batal</button><button className="button primary" disabled={busy || !validForm}><Check size={15} /> Simpan perubahan</button></div>
      </form>
    </section>
  </div>
}

function RentalExtension({ rental, token, execute, busy, onClose }) {
  const [period, setPeriod] = useState('six_hour')
  const [days, setDays] = useState('1')
  const [paymentMode, setPaymentMode] = useState('')
  const [partialPayment, setPartialPayment] = useState('')
  const [method, setMethod] = useState(rental.payment_method || 'cash')
  const item = rental.items[0]
  let extension = null
  let extensionError = ''
  try {
    extension = calculateRentalExtension(period, period === 'day' ? Number(days) : 1, {
      rateSixHour: item?.rate_six_hour,
      rateTwelveHour: item?.rate_twelve_hour,
      rateDay: item?.rate_day,
    })
  } catch {
    const invalidDays = period === 'day' && (!Number.isSafeInteger(Number(days)) || Number(days) < 1 || Number(days) > 3650)
    extensionError = invalidDays ? 'Jumlah hari tambahan harus berupa bilangan bulat antara 1 dan 3.650.' : 'Tarif perpanjangan belum diatur pada unit sewa ini.'
  }
  const amount = extension?.amount || 0
  const paymentAmount = paymentMode === 'full' ? amount : paymentMode === 'unpaid' ? 0 : Number(partialPayment)
  const paymentValid = paymentMode === 'unpaid'
    || paymentMode === 'full' && amount > 0
    || paymentMode === 'partial' && Number.isSafeInteger(paymentAmount) && paymentAmount > 0 && paymentAmount < amount
  const newDueAt = extension ? addLocalMinutes(rental.due_at, extension.addedMinutes) : rental.due_at
  const now = localDateTime()
  const dueForExtension = rental.start_at <= now && rental.due_at > now
  const submit = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.extendRental({
      token,
      rental_id: rental.id,
      extension_period: period,
      days: period === 'day' ? Number(days) : 1,
      payment_mode: paymentMode,
      initial_payment_amount: paymentAmount,
      method,
    }), 'Masa sewa berhasil diperpanjang.')
    if (saved !== null) onClose()
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="receipt-modal rental-edit-modal" role="dialog" aria-modal="true" aria-labelledby="rental-extension-title">
      <div className="receipt-heading"><div><CalendarDays size={18} /><span><b id="rental-extension-title">Perpanjang sewa {rental.code}</b><small>Jadwal baru diperiksa agar tidak bentrok dengan transaksi lain</small></span></div><button className="icon-button" aria-label="Tutup perpanjangan" onClick={onClose}><X size={18} /></button></div>
      <form className="form-panel" onSubmit={submit}>
        <div className="device-summary"><Smartphone size={18} /><div><b>{item?.model} · IMEI {item?.imei}</b><span>Jatuh tempo saat ini: {dateTimeLabel(rental.due_at)}</span></div></div>
        <div className="form-grid two">
          <SelectField label="Tambahan masa sewa" value={period} onChange={(event) => setPeriod(event.target.value)} options={[['six_hour', '6 jam'], ['twelve_hour', '12 jam'], ['day', 'Hari']]} />
          {period === 'day' && <TextField label="Jumlah hari tambahan" type="number" min="1" max="3650" step="1" value={days} onChange={(event) => setDays(event.target.value)} required />}
          <SelectField label="Pembayaran perpanjangan" value={paymentMode} onChange={(event) => setPaymentMode(event.target.value)} required options={[['', 'Pilih status pembayaran'], ['unpaid', 'Belum dibayar'], ['full', 'Lunas'], ...(amount > 1 ? [['partial', 'Sebagian']] : [])]} />
          {paymentMode === 'partial' && <TextField label={`Jumlah dibayar (maks. ${money(Math.max(0, amount - 1))})`} type="number" min="1" max={Math.max(1, amount - 1)} step="1" value={partialPayment} onChange={(event) => setPartialPayment(event.target.value)} required />}
          <SelectField label="Metode pembayaran" value={method} onChange={(event) => setMethod(event.target.value)} options={Object.entries(paymentLabels)} />
        </div>
        <div className="quote-panel">
          <div className="quote-row"><span>Jatuh tempo baru</span><b>{dateTimeLabel(newDueAt)}</b></div>
          <div className="quote-row"><span>Biaya tambahan</span><b>{money(amount)}</b></div>
          <div className="quote-row"><span>Pembayaran sekarang</span><b>{money(paymentAmount || 0)}</b></div>
          <div className="quote-row"><span>Sisa sewa setelah perpanjangan</span><b>{money(rental.balance + amount - (paymentAmount || 0))}</b></div>
        </div>
        {!dueForExtension && <div className="form-error" role="alert">Perpanjangan hanya dapat dilakukan setelah sewa dimulai dan sebelum jatuh tempo.</div>}
        {extensionError && <div className="form-error" role="alert">{extensionError}</div>}
        {!paymentValid && <div className="form-error" role="alert">Pilih status pembayaran atau masukkan jumlah sebagian yang lebih kecil dari biaya perpanjangan.</div>}
        <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Batal</button><button className="button primary" disabled={busy || !extension || !dueForExtension || !paymentValid}><Check size={15} /> Simpan perpanjangan</button></div>
      </form>
    </section>
  </div>
}

function Rentals({ data, execute, token, role, busy, onSelectRental }) {
  const [query, setQuery] = useState('')
  const [paymentDrafts, setPaymentDrafts] = useState({})
  const [paymentKinds, setPaymentKinds] = useState({})
  const [paymentMethods, setPaymentMethods] = useState({})
  const [editingRental, setEditingRental] = useState(null)
  const [extendingRental, setExtendingRental] = useState(null)
  const filtered = data.rentals.filter((rental) => `${rental.code} ${rental.customer?.full_name || ''} ${rental.items[0]?.imei || ''}`.toLowerCase().includes(query.toLowerCase()))
  const pay = async (rental, paymentKind) => {
    const amount = Number(paymentDrafts[rental.id]) || 0
    if (!amount || !paymentKind) return
    await execute(() => window.rentalApi.addPayment({
      token, rental_id: rental.id, amount, kind: paymentKind,
      method: paymentMethods[rental.id] || rental.payment_method || 'cash',
    }), 'Pembayaran berhasil dicatat.')
    setPaymentDrafts((current) => ({ ...current, [rental.id]: '' }))
  }
  const removeRental = async (rental) => {
    if (!window.confirm(`Hapus permanen transaksi sewa ${rental.code} beserta semua pembayaran, perpanjangan, data pengembalian, dan reservasi terkait? Data unit, pelanggan, dan audit log tetap disimpan. Tindakan ini tidak dapat dibatalkan.`)) return
    await execute(() => window.rentalApi.deleteRental({ token, rental_id: rental.id }), 'Transaksi sewa dan rincian terkait berhasil dihapus.')
  }
  return <>
    <PageHeading eyebrow="PENYEWAAN" title="Transaksi & riwayat sewa" subtitle="Pantau pembayaran, masa sewa, dan unit yang sedang dipinjam." />
    <section className="panel table-panel"><div className="panel-heading"><div><h2>Semua transaksi <span className="count-pill">{filtered.length}</span></h2><p>Klik transaksi untuk melihat invoice dan bukti serah terima.</p></div><div className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Kode, pelanggan, atau IMEI…" /></div></div>
      <div className="table-scroll"><table><thead><tr><th>KODE / PELANGGAN</th><th>UNIT / IMEI</th><th>PERIODE</th><th>TOTAL / SISA</th><th>STATUS</th><th>PEMBAYARAN</th><th></th></tr></thead><tbody>{filtered.map((rental) => {
        const returnRecord = data.returns.find((record) => record.rental_id === rental.id)
        const allocatedLate = returnRecord ? Math.min(returnRecord.late_fee, returnRecord.deposit_deduction) : 0
        const allocatedDamage = returnRecord ? Math.max(0, returnRecord.deposit_deduction - allocatedLate) : 0
        const lateDue = returnRecord ? Math.max(0, returnRecord.late_fee - allocatedLate - rental.paidLateFee) : 0
        const damageDue = returnRecord ? Math.max(0, returnRecord.damage_fee - allocatedDamage - rental.paidDamageFee) : 0
        const paymentOptions = [
          ...(rental.balance > 0 ? [['rent', 'Sewa', rental.balance]] : []),
          ...(lateDue > 0 ? [['late_fee', 'Denda', lateDue]] : []),
          ...(damageDue > 0 ? [['damage_fee', 'Kerusakan', damageDue]] : []),
        ]
        const selectedKind = paymentOptions.some(([kind]) => kind === paymentKinds[rental.id]) ? paymentKinds[rental.id] : paymentOptions[0]?.[0]
        const maxPayment = paymentOptions.find(([kind]) => kind === selectedKind)?.[2] || 0
        return <tr key={rental.id}>
        <td><button className="table-link" onClick={() => onSelectRental(rental)}>{rental.code}</button><small>{rental.customer?.full_name}</small></td>
        <td>{rental.items[0]?.model}<small>{rental.items[0]?.imei}</small></td>
        <td>{rentalScheduleLabel(rental)}<small>{rentalDurationLabel(rental)} · tarif {rentalPeriodLabel(rental).toLowerCase()}</small></td>
        <td>{money(rental.rent_total)}<small>Sisa: {money(rental.balance)}</small></td>
        <td><StatusBadge value={rentalStatus(rental)} /></td>
        <td>{paymentOptions.length ? <div className="inline-payment">
          <select aria-label="Jenis pembayaran" value={selectedKind} onChange={(event) => setPaymentKinds((current) => ({ ...current, [rental.id]: event.target.value }))}>{paymentOptions.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select>
          <input aria-label="Jumlah pembayaran" type="number" min="1" max={maxPayment} value={paymentDrafts[rental.id] || ''} onChange={(event) => setPaymentDrafts((current) => ({ ...current, [rental.id]: event.target.value }))} placeholder="Rp" />
          <select aria-label="Metode pembayaran" value={paymentMethods[rental.id] || rental.payment_method || 'cash'} onChange={(event) => setPaymentMethods((current) => ({ ...current, [rental.id]: event.target.value }))}>{Object.entries(paymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          <button className="button small-button" disabled={busy || !selectedKind} onClick={() => pay(rental, selectedKind)}>Catat</button>
        </div> : <span className="muted">Lunas</span>}{returnRecord?.outstanding_fee > 0 && <small>Sisa biaya kembali {money(returnRecord.outstanding_fee)}</small>}</td>
        <td><div className="button-row">{rental.status === 'active' && rental.schedule_mode === 'time' && <button className="button secondary small-button" disabled={busy} onClick={() => setExtendingRental(rental)}><CalendarDays size={13} /> Tambah waktu</button>}{hasAdminAccess(role) && rental.status === 'active' && <button className="button secondary small-button" disabled={busy} onClick={() => setEditingRental(rental)}><Pencil size={13} /> Edit</button>}{role === 'super_admin' && <button className="button danger-outline small-button" disabled={busy} onClick={() => removeRental(rental)}><Trash2 size={13} /> Hapus</button>}</div></td>
      </tr>
      })}</tbody></table></div>
      {!filtered.length && <EmptyState title="Belum ada transaksi sewa" subtitle="Transaksi sewa baru akan tercatat di sini." />}
    </section>
    {editingRental && <RentalEditor rental={editingRental} data={data} token={token} execute={execute} busy={busy} onClose={() => setEditingRental(null)} />}
    {extendingRental && <RentalExtension rental={extendingRental} token={token} execute={execute} busy={busy} onClose={() => setExtendingRental(null)} />}
  </>
}

function Returns({ data, execute, token, notify, busy }) {
  const active = data.rentals.filter((rental) => rental.status === 'active' && rental.start_at <= localDateTime())
  const [rentalId, setRentalId] = useState('')
  const selected = active.find((rental) => rental.id === Number(rentalId))
  const [returnedAt, setReturnedAt] = useState(localDateTime())
  const [condition, setCondition] = useState('good')
  const [imeiChecked, setImeiChecked] = useState(false)
  const [accessoriesChecked, setAccessoriesChecked] = useState(false)
  const [photo, setPhoto] = useState(null)
  const [damageFee, setDamageFee] = useState('')
  const [deviceStatus, setDeviceStatus] = useState('available')
  const [extraPaid, setExtraPaid] = useState('')
  const [method, setMethod] = useState('cash')
  const [notes, setNotes] = useState('')
  const item = selected?.items[0]
  const returnDate = returnedAt.slice(0, 10)
  const returnDateTime = selected?.schedule_mode === 'time' ? returnedAt : `${returnDate}T23:59`
  const late = selected?.schedule_mode === 'time'
    ? calculateProratedLateFee(minutesLate(selected.due_at, returnDateTime), item?.rate_day || 0)
    : selected && returnDate > selected.due_date
      ? calculateLateFee(daysLate(selected.due_date, returnDate), item?.rate_day || 0)
      : 0
  const settlement = calculateDepositSettlement(selected?.paidDeposit || 0, late, Number(damageFee) || 0)
  const choosePhoto = async () => {
    try {
      const file = await window.rentalApi.chooseAttachment({ token, kind: 'return' })
      if (file) setPhoto(file)
    } catch (error) { notify(error.message || 'Foto pengembalian tidak dapat dipilih.') }
  }
  const submit = async (event) => {
    event.preventDefault()
    if (!selected) return
    const saved = await execute(() => window.rentalApi.processReturn({
      token, rental_id: selected.id, returned_at: selected.schedule_mode === 'time' ? returnedAt : returnDate, condition, imei_checked: imeiChecked,
      accessories_checked: accessoriesChecked, photo_name: photo?.storedName || '', photo_label: photo?.originalName || '',
      damage_fee: Number(damageFee) || 0, device_status: deviceStatus, notes, payment_method: method, extra_paid: Number(extraPaid) || 0,
    }), 'Pengembalian berhasil dicatat.')
    if (saved !== null) {
      setRentalId('')
      setImeiChecked(false)
      setAccessoriesChecked(false)
      setDamageFee('')
      setExtraPaid('')
      setPhoto(null)
      setNotes('')
    }
  }
  return <>
    <PageHeading eyebrow="SERAH TERIMA" title="Pengembalian iPhone" subtitle="Periksa IMEI dan aksesori, catat kondisi, biaya keterlambatan, serta status unit." />
    <div className="rental-layout">
      <form className="panel form-panel" onSubmit={submit}>
        <div className="panel-heading"><div><h2>Formulir pengembalian</h2><p>{active.length} penyewaan masih aktif</p></div><ClipboardCheck size={20} /></div>
        <SelectField label="Transaksi sewa" value={rentalId} onChange={(event) => setRentalId(event.target.value)} required options={[['', 'Pilih transaksi aktif'], ...active.map((rental) => [String(rental.id), `${rental.code} · ${rental.customer?.full_name} · ${rental.items[0]?.model}`])]} />
        {selected && <div className="device-summary"><Smartphone size={18} /><div><b>{item?.model} · IMEI {item?.imei}</b><span>Aksesori dipinjamkan: {item?.accessories_snapshot || 'Tidak tercatat'} · Jatuh tempo {selected.schedule_mode === 'time' ? dateTimeLabel(selected.due_at) : dateLabel(selected.due_date)}</span></div></div>}
        <div className="form-grid two">
          <TextField label={selected?.schedule_mode === 'time' ? 'Waktu kembali aktual' : 'Tanggal kembali aktual'} type={selected?.schedule_mode === 'time' ? 'datetime-local' : 'date'} value={selected?.schedule_mode === 'time' ? returnedAt : returnDate} onChange={(event) => setReturnedAt(selected?.schedule_mode === 'time' ? event.target.value : `${event.target.value}T23:59`)} required min={selected?.schedule_mode === 'time' ? selected.start_at : selected?.start_date} />
          <SelectField label="Kondisi saat kembali" value={condition} onChange={(event) => setCondition(event.target.value)} options={Object.entries(conditionLabels)} />
        </div>
        <div className="check-list">
          <label><input type="checkbox" checked={imeiChecked} onChange={(event) => setImeiChecked(event.target.checked)} /> IMEI cocok dengan unit saat serah terima</label>
          <label><input type="checkbox" checked={accessoriesChecked} onChange={(event) => setAccessoriesChecked(event.target.checked)} /> Aksesori telah diperiksa</label>
        </div>
        <div className="form-grid two">
          <TextField label="Denda keterlambatan (otomatis)" value={money(late)} readOnly />
          <TextField label="Biaya kerusakan / kehilangan" type="number" min="0" value={damageFee} onChange={(event) => setDamageFee(event.target.value)} />
          <SelectField label="Status akhir unit" value={deviceStatus} onChange={(event) => setDeviceStatus(event.target.value)} options={Object.entries(returnDeviceLabels)} />
          <TextField label={`Pembayaran denda/kerusakan (maks. ${money(settlement.extraDue)})`} type="number" min="0" max={settlement.extraDue} value={extraPaid} onChange={(event) => setExtraPaid(event.target.value)} />
          <SelectField label="Metode pembayaran biaya" value={method} onChange={(event) => setMethod(event.target.value)} options={Object.entries(paymentLabels)} />
        </div>
        <div className="attachment-control"><span>{photo?.originalName || 'Foto kondisi belum dilampirkan'}</span><button type="button" className="button secondary" onClick={choosePhoto}>Pilih foto</button></div>
        <TextAreaField label="Catatan pemeriksaan" value={notes} onChange={(event) => setNotes(event.target.value)} rows="2" maxLength={1500} />
        <div className="form-actions"><button className="button primary" disabled={busy || !selected}><Check size={15} /> Simpan pengembalian</button></div>
      </form>
      <aside className="panel quote-panel"><div className="panel-heading"><div><h2>Rincian biaya kembali</h2><p>Biaya dihitung berdasarkan kondisi dan waktu pengembalian.</p></div><CreditCard size={20} /></div>
        <div className="quote-row"><span>Denda terlambat</span><b>{money(late)}</b></div>
        <div className="quote-row"><span>Biaya kerusakan</span><b>{money(Number(damageFee) || 0)}</b></div>
        <div className="quote-row"><span>Biaya masih harus dibayar</span><b>{money(settlement.extraDue)}</b></div>
        <div className="quote-note">Jika IMEI/aksesori belum cocok atau kondisi bukan “Baik”, unit yang ditandai tersedia otomatis masuk maintenance.</div>
      </aside>
    </div>
    <section className="panel table-panel"><div className="panel-heading"><div><h2>Riwayat pengembalian</h2><p>Denda, biaya kerusakan, dan kondisi unit.</p></div></div>
      {data.returns.length ? <div className="table-scroll"><table><thead><tr><th>KODE SEWA</th><th>TANGGAL</th><th>KONDISI</th><th>DENDA / KERUSAKAN</th><th>SISA BIAYA</th><th>STATUS UNIT</th><th>FOTO</th></tr></thead><tbody>{data.returns.map((record) => {
        const rental = data.rentals.find((item) => item.id === record.rental_id)
        return <tr key={record.id}><td className="strong">{rental?.code || '—'}</td><td>{dateLabel(record.returned_at)}</td><td>{conditionLabels[record.condition]}</td><td>{money(record.late_fee)} / {money(record.damage_fee)}</td><td>{money(record.outstanding_fee)}</td><td><StatusBadge value={record.device_status} /></td><td>{record.photo_name ? <button className="text-button" onClick={() => openAttachment(token, record.photo_name, notify)}>Buka foto</button> : '—'}</td></tr>
      })}</tbody></table></div> : <EmptyState title="Belum ada pengembalian" subtitle="Catatan pengembalian akan muncul di sini." />}
    </section>
  </>
}

function Reservations({ data, execute, token, role, busy, onConvert }) {
  const [customerId, setCustomerId] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [period, setPeriod] = useState('one_hour')
  const [startAt, setStartAt] = useState(`${plusDays(localDate(), 1)}T09:00`)
  const endAt = addLocalMinutes(startAt, rentalPackages[period].durationMinutes)
  const [notes, setNotes] = useState('')
  const startDate = startAt.slice(0, 10)
  const endDate = endAt.slice(0, 10)
  const scheduleMode = 'time'
  const validRange = Boolean(startAt && endAt && endAt > startAt)
  const available = validRange
    ? data.devices.filter((device) => isDeviceFree(data, device.id, startAt, endAt, null, scheduleMode))
    : []
  const submit = async (event) => {
    event.preventDefault()
    const code = await execute(() => window.rentalApi.createReservation({
      token,
      reservation: {
        customer_id: Number(customerId), device_id: Number(deviceId), schedule_mode: scheduleMode,
        start_date: startDate, end_date: endDate, start_at: startAt, end_at: endAt, notes,
      },
    }), 'Reservasi berhasil dibuat.')
    if (code) { setDeviceId(''); setNotes('') }
  }
  const cancel = async (reservation) => {
    if (!window.confirm(`Batalkan reservasi ${reservation.code}?`)) return
    await execute(() => window.rentalApi.cancelReservation({ token, id: reservation.id }), 'Reservasi dibatalkan.')
  }
  const removeReservation = async (reservation) => {
    if (!window.confirm(`Hapus permanen reservasi ${reservation.code}? Data sewa terkait tidak akan dihapus. Tindakan ini tidak dapat dibatalkan.`)) return
    await execute(() => window.rentalApi.deleteReservation({ token, id: reservation.id }), 'Reservasi berhasil dihapus.')
  }
  return <>
    <PageHeading eyebrow="RESERVASI" title="Kalender & reservasi" subtitle="Lihat masa sewa, jadwal pengembalian, unit tersedia, dan pemesanan mendatang." />
    <div className="management-grid reservation-grid">
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Semua reservasi <span className="count-pill">{data.reservations.length}</span></h2><p>Reservasi aktif, selesai, dan dibatalkan.</p></div></div>
        {data.reservations.length ? <div className="table-scroll"><table><thead><tr><th>KODE</th><th>PELANGGAN</th><th>UNIT</th><th>JADWAL</th><th>STATUS</th><th></th></tr></thead><tbody>{data.reservations.map((reservation) => {
          const device = data.devices.find((item) => item.id === reservation.device_id)
          const customer = data.customers.find((item) => item.id === reservation.customer_id)
          const duration = reservation.schedule_mode === 'time' ? calculateRentalMinutes(reservation.start_at, reservation.end_at) : null
          const packageLabel = duration === null ? 'Jadwal lama' : Object.values(rentalPackages).find((item) => item.durationMinutes === duration)?.label || 'Jadwal lama'
          return <tr key={reservation.id}><td className="strong">{reservation.code}</td><td>{customer?.full_name}</td><td>{device?.model} · {device?.imei}</td><td>{reservation.schedule_mode === 'time' ? `${dateTimeLabel(reservation.start_at)} – ${dateTimeLabel(reservation.end_at)}` : `${dateLabel(reservation.start_date)} – ${dateLabel(reservation.end_date)}`}<small>{packageLabel}</small></td><td><StatusBadge value={reservation.status} label={reservation.status === 'confirmed' ? 'Aktif' : reservation.status === 'fulfilled' ? 'Selesai' : 'Dibatalkan'} /></td><td><div className="button-row">{reservation.status === 'confirmed' && <><button className="button small-button" onClick={() => onConvert(reservation)}>Buat sewa</button><button className="button danger-outline small-button" disabled={busy} onClick={() => cancel(reservation)}>Batalkan</button></>}{role === 'super_admin' && <button className="button danger-outline small-button" disabled={busy} onClick={() => removeReservation(reservation)}><Trash2 size={13} /> Hapus</button>}</div></td></tr>
        })}</tbody></table></div> : <EmptyState title="Belum ada reservasi" subtitle="Buat reservasi pada formulir di sebelah." />}
      </section>
      <form className="panel form-panel" onSubmit={submit}><div className="panel-heading"><div><h2>Reservasi unit</h2><p>Ketersediaan diperiksa ulang saat disimpan.</p></div><CalendarDays size={20} /></div>
        <SelectField label="Pelanggan" value={customerId} onChange={(event) => setCustomerId(event.target.value)} required options={[['', 'Pilih pelanggan'], ...data.customers.filter((item) => item.status === 'active').map((item) => [String(item.id), `${item.full_name} · ${item.phone}`])]} />
        <SelectField label="Paket reservasi" value={period} onChange={(event) => setPeriod(event.target.value)} options={Object.entries(periodLabels)} />
        <div className="form-grid two">
          <TextField label="Mulai reservasi" type="datetime-local" min={localDateTime()} value={startAt} onChange={(event) => setStartAt(event.target.value)} required />
          <TextField label="Selesai otomatis" type="datetime-local" value={endAt} readOnly />
        </div>
        <SelectField label={`Unit tersedia (${available.length})`} value={deviceId} onChange={(event) => setDeviceId(event.target.value)} required options={[['', 'Pilih unit'], ...available.map((item) => [String(item.id), `${item.model} ${item.capacity_gb} GB · ${item.imei}`])]} />
        <TextAreaField label="Catatan" value={notes} onChange={(event) => setNotes(event.target.value)} rows="3" maxLength={500} />
        <button className="button primary" disabled={busy || !validRange || !available.length}><Check size={15} /> Simpan reservasi</button>
      </form>
    </div>
  </>
}

function Calendar({ data, onSelectRental }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const year = month.getFullYear()
  const monthNumber = month.getMonth()
  const firstOffset = (new Date(year, monthNumber, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, monthNumber + 1, 0).getDate()
  const cells = [...Array(firstOffset).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)]
  while (cells.length % 7) cells.push(null)
  const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(month)
  const eventsForDay = (day) => {
    if (!day) return []
    const date = `${year}-${String(monthNumber + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const rentals = data.rentals.filter((rental) => rental.status === 'active' && rental.start_date <= date && rental.due_date >= date).map((rental) => {
      const timeRange = rental.schedule_mode === 'time' ? ` · ${rental.start_at.slice(11, 16)}–${rental.due_at.slice(11, 16)}` : ''
      const overdue = rental.overdue && date === localDate()
      return { type: 'rental', id: rental.id, label: `${rental.items[0]?.model} · ${rental.customer?.full_name}${timeRange}${overdue ? ' · TERLAMBAT' : ''}`, due: rental.due_date === date, overdue, rental }
    })
    if (date === localDate()) {
      data.rentals.filter((rental) => rental.overdue && !(rental.start_date <= date && rental.due_date >= date)).forEach((rental) => rentals.push({ type: 'rental', id: rental.id, label: `${rental.items[0]?.model} · TERLAMBAT`, overdue: true, rental }))
    }
    const reservations = data.reservations.filter((item) => item.status === 'confirmed' && item.start_date <= date && item.end_date >= date).map((item) => {
      const device = data.devices.find((deviceItem) => deviceItem.id === item.device_id)
      const timeRange = item.schedule_mode === 'time' ? ` · ${item.start_at.slice(11, 16)}–${item.end_at.slice(11, 16)}` : ''
      return { type: 'reservation', label: `${device?.model} · reservasi${timeRange}` }
    })
    return [...rentals, ...reservations]
  }
  const monthEvents = data.rentals.filter((rental) => rental.status === 'active' && rental.start_date.slice(0, 7) <= `${year}-${String(monthNumber + 1).padStart(2, '0')}` && rental.due_date.slice(0, 7) >= `${year}-${String(monthNumber + 1).padStart(2, '0')}`)
    .map((rental) => {
      const timeRange = rental.schedule_mode === 'time' ? ` · ${rental.start_at.slice(11, 16)}–${rental.due_at.slice(11, 16)}` : ''
      return { date: rental.due_date, label: `${rental.code} · ${rental.items[0]?.model} · ${rental.customer?.full_name}${timeRange}`, rental }
    })
    .concat(data.reservations.filter((item) => item.status === 'confirmed' && item.start_date.slice(0, 7) <= `${year}-${String(monthNumber + 1).padStart(2, '0')}` && item.end_date.slice(0, 7) >= `${year}-${String(monthNumber + 1).padStart(2, '0')}`).map((item) => {
      const timeRange = item.schedule_mode === 'time' ? ` · ${item.start_at.slice(11, 16)}–${item.end_at.slice(11, 16)}` : ''
      return { date: item.start_date, label: `${item.code} · reservasi mulai${timeRange}` }
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
  return <>
    <PageHeading eyebrow="KALENDER" title="Ketersediaan unit" subtitle="Jadwal sewa, tanggal pengembalian, reservasi, dan keterlambatan." action={<button className="button secondary" onClick={() => setMonth(new Date())}>Hari ini</button>} />
    <section className="panel calendar-panel">
      <div className="calendar-toolbar"><button className="icon-button" aria-label="Bulan sebelumnya" onClick={() => setMonth(new Date(year, monthNumber - 1, 1))}><ChevronLeft /></button><h2>{monthLabel}</h2><button className="icon-button" aria-label="Bulan berikutnya" onClick={() => setMonth(new Date(year, monthNumber + 1, 1))}><ChevronRight /></button></div>
      <div className="calendar-grid calendar-weekdays">{['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((day) => <div key={day}>{day}</div>)}</div>
      <div className="calendar-grid">{cells.map((day, index) => {
        const events = eventsForDay(day)
        const date = day ? `${year}-${String(monthNumber + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` : ''
        return <div key={`${day || 'blank'}-${index}`} className={`calendar-cell ${date === localDate() ? 'calendar-today' : ''}`}>
          {day && <><b>{day}</b><div className="calendar-events">{events.slice(0, 3).map((event, eventIndex) => <button key={`${event.type}-${event.id || eventIndex}`} className={`calendar-event ${event.type} ${event.due ? 'due' : ''} ${event.overdue ? 'overdue' : ''}`} title={event.label} onClick={() => event.rental && onSelectRental(event.rental)}>{event.label}</button>)}{events.length > 3 && <small>+{events.length - 3} lainnya</small>}</div></>}
        </div>
      })}</div>
      <div className="calendar-legend"><span><i className="legend-rental" />Sedang disewa</span><span><i className="legend-reservation" />Reservasi</span><span><i className="legend-due" />Jatuh tempo</span><span><i className="legend-late" />Terlambat</span></div>
    </section>
    <section className="panel table-panel"><div className="panel-heading"><div><h2>Jadwal pengembalian bulan ini</h2><p>{monthEvents.length} jadwal sewa atau reservasi yang beririsan.</p></div></div>
      {monthEvents.length ? <div className="table-scroll"><table><thead><tr><th>TANGGAL KEMBALI / MULAI</th><th>JADWAL</th><th>TRANSAKSI</th></tr></thead><tbody>{monthEvents.map((event, index) => <tr key={`${event.date}-${index}`} className={event.rental ? 'clickable-row' : ''} onClick={() => event.rental && onSelectRental(event.rental)}><td>{dateLabel(event.date)}</td><td>{event.label}</td><td>{event.rental && <StatusBadge value={event.rental.overdue ? 'overdue' : 'rented'} label={event.rental.overdue ? 'Terlambat' : event.rental.due_date === localDate() ? 'Jatuh tempo hari ini' : 'Berjalan'} />}</td></tr>)}</tbody></table></div> : <EmptyState title="Tidak ada jadwal di bulan ini" subtitle="Reservasi dan transaksi baru akan muncul pada kalender." />}
    </section>
  </>
}

function Maintenance({ data, execute, token, busy }) {
  const candidates = data.devices.filter((device) => !['lost'].includes(device.base_status) && !data.rentals.some((rental) => rental.status === 'active' && rental.items.some((item) => item.device_id === device.id)))
  const [deviceId, setDeviceId] = useState('')
  const [description, setDescription] = useState('')
  const [cost, setCost] = useState('')
  const submit = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.createMaintenance({ token, device_id: Number(deviceId), description, cost: Number(cost) || 0 }), 'Unit masuk daftar maintenance.')
    if (saved !== null) { setDescription(''); setCost('') }
  }
  const complete = async (record, finalStatus) => {
    await execute(() => window.rentalApi.completeMaintenance({ token, id: record.id, final_status: finalStatus }), 'Maintenance berhasil ditutup.')
  }
  return <>
    <PageHeading eyebrow="PERAWATAN" title="Maintenance unit" subtitle="Catat perbaikan, biaya, dan status kesiapan setiap unit." />
    <div className="management-grid">
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Riwayat maintenance</h2><p>Unit rusak atau dalam perawatan tidak dapat disewakan.</p></div></div>
        {data.maintenance.length ? <div className="table-scroll"><table><thead><tr><th>UNIT</th><th>CATATAN</th><th>MULAI</th><th>BIAYA</th><th>STATUS</th><th></th></tr></thead><tbody>{data.maintenance.map((record) => <tr key={record.id}><td>{record.model}<small>{record.imei}</small></td><td>{record.description}</td><td>{dateTimeLabel(record.started_at)}</td><td>{money(record.cost)}</td><td><StatusBadge value={record.status} label={record.status === 'open' ? 'Berjalan' : 'Selesai'} /></td><td>{record.status === 'open' && <div className="button-row"><button className="button small-button" disabled={busy} onClick={() => complete(record, 'available')}>Selesai</button><button className="button danger-outline small-button" disabled={busy} onClick={() => complete(record, 'damaged')}>Tetap rusak</button></div>}</td></tr>)}</tbody></table></div> : <EmptyState title="Belum ada catatan maintenance" subtitle="Masukkan unit untuk mulai mencatat perawatan." />}
      </section>
      <form className="panel form-panel" onSubmit={submit}><div className="panel-heading"><div><h2>Catat perawatan</h2><p>Unit yang sedang disewa tidak dapat dipilih.</p></div><Wrench size={20} /></div>
        <SelectField label="Unit iPhone" value={deviceId} onChange={(event) => setDeviceId(event.target.value)} required options={[['', 'Pilih unit'], ...candidates.map((device) => [String(device.id), `${device.model} · ${device.imei} (${deviceLabels[device.status]})`])]} />
        <TextAreaField label="Rincian kerusakan / perawatan" value={description} onChange={(event) => setDescription(event.target.value)} rows="4" maxLength={1000} required />
        <TextField label="Perkiraan biaya (rupiah)" type="number" min="0" value={cost} onChange={(event) => setCost(event.target.value)} />
        <button className="button primary" disabled={busy || !candidates.length}><Wrench size={15} /> Simpan maintenance</button>
      </form>
    </div>
  </>
}

function Reports({ data, execute, token, role }) {
  const [startDate, setStartDate] = useState(plusDays(localDate(), -30))
  const [endDate, setEndDate] = useState(localDate())
  const payments = data.payments.filter((payment) => !['deposit', 'deposit_refund'].includes(payment.kind)
    && payment.paid_at.slice(0, 10) >= startDate && payment.paid_at.slice(0, 10) <= endDate)
  const revenuePayments = payments.filter((payment) => ['rent', 'late_fee', 'damage_fee'].includes(payment.kind))
  const rentRevenue = revenuePayments.filter((payment) => payment.kind === 'rent').reduce((sum, payment) => sum + payment.amount, 0)
  const periodRentals = data.rentals.filter((rental) => rental.created_at.slice(0, 10) >= startDate && rental.created_at.slice(0, 10) <= endDate)
  const discountTotal = periodRentals.reduce((sum, rental) => sum + (rental.discount_amount || 0), 0)
  const fees = revenuePayments.filter((payment) => ['late_fee', 'damage_fee'].includes(payment.kind)).reduce((sum, payment) => sum + payment.amount, 0)
    + data.returns.filter((record) => record.returned_at.slice(0, 10) >= startDate && record.returned_at.slice(0, 10) <= endDate).reduce((sum, record) => sum + record.deposit_deduction, 0)
  const popular = data.rentals.reduce((result, rental) => {
    const item = rental.items[0]
    const unit = item ? `${item.model} · IMEI ${item.imei_snapshot}` : 'Unit tidak dikenal'
    result[unit] = (result[unit] || 0) + 1
    return result
  }, {})
  const topDevices = Object.entries(popular).sort((a, b) => b[1] - a[1]).slice(0, 10)
  const reportReturns = data.returns.filter((record) => record.returned_at.slice(0, 10) >= startDate && record.returned_at.slice(0, 10) <= endDate)
  const exportExcel = async () => {
    const paymentRows = payments.map((payment) => {
      const rental = data.rentals.find((item) => item.id === payment.rental_id)
      return [payment.paid_at, rental?.code || '', rental?.customer?.full_name || '', paymentKindLabels[payment.kind], paymentLabels[payment.method], payment.amount]
    })
    const returnRows = reportReturns.map((record) => {
      const rental = data.rentals.find((item) => item.id === record.rental_id)
      return [record.returned_at, rental?.code || '', rental?.customer?.full_name || '', record.late_fee, record.damage_fee, record.outstanding_fee]
    })
    const rentalRows = periodRentals.map((rental) => [
      rental.created_at, rental.code, rental.customer?.full_name || '', rentalDurationLabel(rental),
      rental.subtotal ?? rental.rent_total, rental.discount_amount || 0, rental.rent_total,
    ])
    const filename = `laporan-penyewaan-${startDate}-${endDate}.xlsx`
    const sheets = [
      {
        name: 'Ringkasan',
        headers: ['Metrik', 'Nilai'],
        rows: [
          ['Periode mulai', startDate],
          ['Periode akhir', endDate],
          ['Jumlah pembayaran', payments.length],
          ['Pendapatan sewa', rentRevenue],
          ['Potongan harga', discountTotal],
          ['Denda & kerusakan', fees],
        ],
      },
      { name: 'Pembayaran', headers: ['Tanggal', 'Kode sewa', 'Pelanggan', 'Jenis pembayaran', 'Metode', 'Jumlah'], rows: paymentRows },
      { name: 'Transaksi sewa', headers: ['Tanggal', 'Kode sewa', 'Pelanggan', 'Paket', 'Subtotal', 'Potongan harga', 'Total setelah potongan'], rows: rentalRows },
      {
        name: 'Pengembalian',
        headers: ['Tanggal', 'Kode sewa', 'Pelanggan', 'Denda keterlambatan', 'Biaya kerusakan', 'Sisa tagihan'],
        rows: returnRows,
      },
      { name: 'Unit populer', headers: ['Unit', 'Jumlah disewa'], rows: topDevices.map(([unit, count]) => [unit, count]) },
    ]
    await execute(() => window.rentalApi.exportExcel({ token, filename, sheets }), 'Laporan Excel berhasil disimpan.')
  }
  const exportPdf = async () => {
    const filename = `laporan-penyewaan-${startDate}-${endDate}.pdf`
    await execute(() => window.rentalApi.exportReportPdf({ token, filename }), 'Laporan PDF berhasil disimpan.')
  }
  const backup = async () => {
    await execute(() => window.rentalApi.backupDatabase({ token }), 'Backup database dan lampiran berhasil.')
  }
  return <>
    <PageHeading eyebrow="LAPORAN" title="Laporan penyewaan" subtitle="Pendapatan sewa, biaya pengembalian, dan unit paling sering disewa." action={<div className="button-row"><button className="button secondary" onClick={exportExcel}><FileSpreadsheet size={15} /> Excel</button><button className="button secondary" onClick={exportPdf}><Printer size={15} /> PDF</button>{hasAdminAccess(role) && <button className="button secondary" onClick={backup}><HardDriveDownload size={15} /> Backup</button>}</div>} />
    <section className="panel report-filter"><TextField label="Dari tanggal" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /><TextField label="Sampai tanggal" type="date" min={startDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} /><span>{payments.length} pembayaran pada periode</span></section>
    <section className="metrics-grid report-metrics">
      <Metric icon={Wallet} label="Pendapatan sewa" value={money(rentRevenue)} hint="Pembayaran awal dan pelunasan" color="blue" />
      <Metric icon={FileText} label="Denda & kerusakan" value={money(fees)} hint="Pembayaran biaya pengembalian" color="orange" />
      <Metric icon={Wallet} label="Potongan harga" value={money(discountTotal)} hint="Potongan dari transaksi pada periode" color="slate" />
    </section>
    <div className="dashboard-columns">
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Pembayaran pada periode</h2><p>Termasuk pembayaran awal, pelunasan, serta biaya pengembalian.</p></div></div>
        {payments.length ? <div className="table-scroll"><table><thead><tr><th>TANGGAL</th><th>KODE</th><th>PELANGGAN</th><th>JENIS</th><th>METODE</th><th>JUMLAH</th></tr></thead><tbody>{payments.map((payment) => {
          const rental = data.rentals.find((item) => item.id === payment.rental_id)
          return <tr key={payment.id}><td>{dateTimeLabel(payment.paid_at)}</td><td>{rental?.code}</td><td>{rental?.customer?.full_name}</td><td>{paymentKindLabels[payment.kind]}</td><td>{paymentLabels[payment.method]}</td><td className="strong">{money(payment.amount)}</td></tr>
        })}</tbody></table></div> : <EmptyState title="Belum ada pembayaran" subtitle="Pembayaran pada rentang tanggal ini belum tercatat." />}
      </section>
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Unit paling sering disewa</h2><p>Diurutkan menurut jumlah transaksi.</p></div></div>
        {topDevices.length ? <div className="top-device-list">{topDevices.map(([model, count], index) => <div key={model}><span className="rank">{index + 1}</span><b>{model}</b><span>{count} sewa</span></div>)}</div> : <EmptyState title="Belum ada data sewa" subtitle="Peringkat unit akan tampil setelah ada transaksi." />}
      </section>
    </div>
    <section className="panel table-panel activity-report"><div className="panel-heading"><div><h2>Laporan pengembalian</h2><p>Denda keterlambatan dan biaya kerusakan.</p></div></div>
      {reportReturns.length ? <div className="table-scroll"><table><thead><tr><th>TANGGAL</th><th>KODE SEWA</th><th>DENDA</th><th>KERUSAKAN</th><th>SISA TAGIHAN</th></tr></thead><tbody>{reportReturns.map((record) => {
        const rental = data.rentals.find((item) => item.id === record.rental_id)
        return <tr key={record.id}><td>{dateLabel(record.returned_at)}</td><td>{rental?.code}</td><td>{money(record.late_fee)}</td><td>{money(record.damage_fee)}</td><td>{money(record.outstanding_fee)}</td></tr>
      })}</tbody></table></div> : <EmptyState title="Belum ada pengembalian" subtitle="Rincian biaya pengembalian akan tampil di sini." />}
    </section>
  </>
}

function UsersPage({ data, execute, token, currentUser, busy }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('cashier')
  const roleOptions = [['cashier', 'Kasir'], ['admin', 'Admin']]
  if (currentUser.role === 'super_admin') roleOptions.push(['super_admin', 'Super admin'])
  const submit = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.createUser({ token, username, password, role }), 'Akun pengguna berhasil dibuat.')
    if (saved !== null) { setUsername(''); setPassword('') }
  }
  const toggle = async (user) => {
    await execute(() => window.rentalApi.setUserActive({ token, id: user.id, active: !user.active }), `Akun ${user.active ? 'dinonaktifkan' : 'diaktifkan'}.`)
  }
  return <>
    <PageHeading eyebrow="KEAMANAN" title="Pengguna & aktivitas" subtitle="Kelola akun dan tinjau catatan aktivitas aplikasi." />
    <div className="management-grid">
      <section className="panel table-panel"><div className="panel-heading"><div><h2>Akun pengguna</h2><p>Password tidak pernah ditampilkan atau dikirim ke renderer.</p></div></div>
        <div className="table-scroll"><table><thead><tr><th>USERNAME</th><th>ROLE</th><th>DIBUAT</th><th>STATUS</th><th></th></tr></thead><tbody>{(data.users || []).map((user) => <tr key={user.id}><td className="strong">{user.username}{user.id === currentUser.userId && <small>Sedang digunakan</small>}</td><td>{roleLabel(user.role)}</td><td>{dateTimeLabel(user.created_at)}</td><td><StatusBadge value={user.active ? 'active' : 'blocked'} label={user.active ? 'Aktif' : 'Nonaktif'} /></td><td>{user.id !== currentUser.userId && (currentUser.role === 'super_admin' || user.role !== 'super_admin') && <button className="button secondary small-button" disabled={busy} onClick={() => toggle(user)}>{user.active ? 'Nonaktifkan' : 'Aktifkan'}</button>}</td></tr>)}</tbody></table></div>
      </section>
      <form className="panel form-panel" onSubmit={submit}><div className="panel-heading"><div><h2>Buat akun</h2><p>Gunakan password yang berbeda untuk setiap pengguna.</p></div><ShieldCheck size={20} /></div>
        <TextField label="Username" value={username} onChange={(event) => setUsername(event.target.value)} minLength="3" maxLength="32" required autoComplete="off" />
        <TextField label="Password (minimal 10 karakter)" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength="10" maxLength="200" required autoComplete="new-password" />
        <SelectField label="Hak akses" value={role} onChange={(event) => setRole(event.target.value)} options={roleOptions} />
        <button className="button primary" disabled={busy}><Plus size={15} /> Buat akun</button>
      </form>
    </div>
    <section className="panel table-panel"><div className="panel-heading"><div><h2>Catatan aktivitas terbaru</h2><p>Perubahan dan tindakan akun tersimpan untuk audit lokal.</p></div></div>
      {data.activityLogs?.length ? <div className="table-scroll"><table><thead><tr><th>WAKTU</th><th>PENGGUNA</th><th>AKSI</th><th>OBJEK</th><th>RINCIAN</th></tr></thead><tbody>{data.activityLogs.map((log) => <tr key={log.id}><td>{dateTimeLabel(log.created_at)}</td><td>{log.username || 'Sistem'}</td><td>{log.action}</td><td>{log.entity}</td><td>{log.details}</td></tr>)}</tbody></table></div> : <EmptyState title="Belum ada aktivitas" subtitle="Aktivitas pengguna akan tampil setelah tindakan pertama." />}
    </section>
  </>
}

function PrinterSettings({ token, execute, busy }) {
  const [printers, setPrinters] = useState([])
  const [bluetoothPorts, setBluetoothPorts] = useState([])
  const [connectionType, setConnectionType] = useState('windows')
  const [printerName, setPrinterName] = useState('')
  const [bluetoothPort, setBluetoothPort] = useState('')
  const [bluetoothBaudRate, setBluetoothBaudRate] = useState('9600')
  const [paperWidth, setPaperWidth] = useState('58')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const config = await window.rentalApi.getPrinterConfiguration({ token })
      setPrinters(config.printers)
      setBluetoothPorts(config.bluetoothPorts)
      setConnectionType(config.connectionType)
      setPrinterName(config.printerName)
      setBluetoothPort(config.bluetoothPort)
      setBluetoothBaudRate(config.bluetoothBaudRate)
      setPaperWidth(String(config.paperWidth))
    } catch (loadError) {
      setError(loadError.message || 'Daftar printer tidak dapat dimuat.')
    } finally {
      setLoading(false)
    }
  }, [token])
  useEffect(() => { refresh() }, [refresh])
  const save = async (event) => {
    event.preventDefault()
    const saved = await execute(() => window.rentalApi.savePrinterConfiguration({
      token,
      connection_type: connectionType,
      printer_name: printerName,
      bluetooth_port: bluetoothPort,
      bluetooth_baud_rate: Number(bluetoothBaudRate),
      paper_width: Number(paperWidth),
    }), 'Pengaturan printer thermal berhasil disimpan.')
    if (saved !== null) await refresh()
  }
  const savedPrinterUnavailable = connectionType === 'windows' && Boolean(printerName && !printers.some((printer) => printer.name === printerName))
  const savedBluetoothUnavailable = connectionType === 'bluetooth' && Boolean(bluetoothPort && !bluetoothPorts.some((port) => port.path === bluetoothPort))
  return <>
    <PageHeading eyebrow="PENGATURAN" title="Printer thermal" subtitle="Cetak melalui printer Windows atau Bluetooth langsung lewat port serial." action={<button className="button secondary" onClick={refresh} disabled={loading}><RefreshCw size={15} /> Muat ulang printer</button>} />
    <form className="panel form-panel printer-settings" onSubmit={save}>
      <div className="panel-heading"><div><h2>Printer nota</h2><p>Pilih metode koneksi yang sesuai dengan printer thermal.</p></div><Printer size={20} /></div>
      <SelectField label="Metode koneksi printer" value={connectionType} onChange={(event) => setConnectionType(event.target.value)} options={[
        ['windows', 'Printer Windows (driver)'],
        ['bluetooth', 'Bluetooth langsung (COM)'],
      ]} />
      {connectionType === 'windows' ? <SelectField label="Printer yang terhubung" value={printerName} onChange={(event) => setPrinterName(event.target.value)} required disabled={loading} options={[
        ['', loading ? 'Memuat daftar printer…' : 'Pilih printer thermal'],
        ...(savedPrinterUnavailable ? [[printerName, `${printerName} · tidak terhubung`]] : []),
        ...printers.map((printer) => [printer.name, `${printer.displayName}${printer.isDefault ? ' · Default' : ''}`]),
      ]} /> : <SelectField label="Port serial Bluetooth" value={bluetoothPort} onChange={(event) => setBluetoothPort(event.target.value)} required disabled={loading} options={[
        ['', loading ? 'Memuat daftar port…' : 'Pilih port COM Bluetooth'],
        ...(savedBluetoothUnavailable ? [[bluetoothPort, `${bluetoothPort} · tidak tersedia`]] : []),
        ...bluetoothPorts.map((port) => [port.path, port.displayName]),
      ]} />}
      {connectionType === 'bluetooth' && <SelectField label="Kecepatan port" value={bluetoothBaudRate} onChange={(event) => setBluetoothBaudRate(event.target.value)} options={[
        ['9600', '9600 bps'], ['19200', '19200 bps'], ['38400', '38400 bps'], ['57600', '57600 bps'], ['115200', '115200 bps'],
      ]} />}
      <SelectField label="Lebar kertas" value={paperWidth} onChange={(event) => setPaperWidth(event.target.value)} options={ [['58', '58 mm'], ['80', '80 mm']] } />
      <div className="quote-note">{connectionType === 'bluetooth'
        ? 'Pasangkan printer Bluetooth di Windows, lalu buat/pilih port COM keluar untuk perangkat tersebut. Mode langsung mengirim nota ESC/POS tanpa driver printer Windows; umumnya mendukung printer Bluetooth Classic dengan port serial.'
        : 'Printer Bluetooth harus sudah dipasangkan dan ditambahkan di Windows melalui Bluetooth & perangkat → Printer & pemindai.'}</div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {!loading && connectionType === 'windows' && printers.length === 0 && <div className="form-error" role="status">Windows belum menemukan printer. Pastikan driver printer terpasang dan statusnya online.</div>}
      {!loading && connectionType === 'bluetooth' && bluetoothPorts.length === 0 && <div className="form-error" role="status">Port serial Bluetooth belum ditemukan. Pasangkan printer di Windows dan siapkan port COM keluar.</div>}
      {savedPrinterUnavailable && <div className="form-error" role="status">Printer tersimpan tidak tersedia. Sambungkan kembali atau pilih printer lain dari daftar Windows.</div>}
      {savedBluetoothUnavailable && <div className="form-error" role="status">Port Bluetooth tersimpan tidak tersedia. Hubungkan printer kembali atau pilih port lain.</div>}
      <button className="button primary" disabled={busy || loading || (connectionType === 'windows' ? !printerName || savedPrinterUnavailable : !bluetoothPort || savedBluetoothUnavailable)}><Check size={15} /> Simpan pengaturan printer</button>
    </form>
  </>
}

function RentalReceipt({ rental, data, onClose, token, notify }) {
  const device = rental.items[0]
  const paymentRecords = data.payments.filter((payment) => payment.rental_id === rental.id)
  const extensionRecords = data.rentalExtensions.filter((extension) => extension.rental_id === rental.id)
  const returnRecord = data.returns.find((record) => record.rental_id === rental.id)
  const printReceipt = () => {
    window.print()
  }
  const printThermalReceipt = async () => {
    try {
      const config = await window.rentalApi.getPrinterConfiguration({ token })
      document.body.dataset.thermalWidth = String(config.paperWidth)
      document.body.classList.add('thermal-print')
      await window.rentalApi.printThermalReceipt({ token, rental_id: rental.id })
      notify(`Nota dikirim melalui ${config.connectionType === 'bluetooth' ? config.bluetoothPort : config.printerName}.`)
    } catch (error) {
      notify(error.message || 'Nota thermal gagal dicetak.')
    } finally {
      document.body.classList.remove('thermal-print')
      delete document.body.dataset.thermalWidth
    }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="receipt-modal">
    <div className="receipt-heading"><div><span className="brand-icon"><Smartphone size={18} /></span><span><b>AUMI SEWA IPHONE</b><small>INVOICE & BUKTI SERAH TERIMA</small></span></div><button className="icon-button no-print" aria-label="Tutup invoice" onClick={onClose}><X size={18} /></button></div>
    <div className="receipt-title"><h2>{rental.code}</h2><StatusBadge value={rentalStatus(rental)} /></div>
    <div className="receipt-grid"><div><small>Pelanggan</small><b>{rental.customer?.full_name}</b><span>Telepon: {rental.customer?.phone}</span></div><div><small>Perangkat</small><b>{device?.model} · {device?.capacity_gb} GB · {device?.color}</b><span>IMEI: {device?.imei_snapshot || device?.imei}</span><span>Aksesori: {device?.accessories_snapshot || '—'}</span></div></div>
    <div className="receipt-grid"><div><small>Periode sewa</small><b>{rentalScheduleLabel(rental)}</b><span>{rentalDurationLabel(rental)} · Tarif {rentalPeriodLabel(rental).toLowerCase()} {money(rental.rate_amount)}</span></div><div><small>Pembayaran</small><b>Total sewa {money(rental.rent_total)}</b><span>Subtotal {money(rental.subtotal ?? rental.rent_total)} · Potongan {money(rental.discount_amount || 0)}</span><span>Telah dibayar {money(rental.paidRent ?? rental.down_payment)} · Sisa {money(rental.balance)}</span></div></div>
    {rental.agreement_notes && <div className="receipt-notes"><b>Catatan perjanjian</b><p>{rental.agreement_notes}</p></div>}
    {extensionRecords.length > 0 && <div className="receipt-notes"><b>Riwayat perpanjangan</b>{extensionRecords.map((extension) => <p key={extension.id}>{dateTimeLabel(extension.created_at)} · Tambahan {extension.added_minutes % 1440 === 0 ? `${extension.added_minutes / 1440} hari` : `${extension.added_minutes / 60} jam`} · Biaya {money(extension.amount)} · Dibayar {money(extension.paid_amount)}</p>)}</div>}
    {paymentRecords.length > 0 && <div className="receipt-notes"><b>Riwayat pembayaran</b>{paymentRecords.map((payment) => <p key={payment.id}>{dateTimeLabel(payment.paid_at)} · {paymentKindLabels[payment.kind]} · {paymentLabels[payment.method]} · {money(payment.amount)}</p>)}</div>}
    {returnRecord && <div className="receipt-notes"><b>Pengembalian</b><p>{dateTimeLabel(returnRecord.returned_at)} · {conditionLabels[returnRecord.condition]} · Denda {money(returnRecord.late_fee)} · Kerusakan {money(returnRecord.damage_fee)}</p>{returnRecord.photo_name && <button className="text-button no-print" onClick={() => openAttachment(token, returnRecord.photo_name, notify)}>Buka foto kondisi</button>}</div>}
    <div className="receipt-signatures"><span>Diserahkan oleh<br /><br />____________________</span><span>Diterima pelanggan<br /><br />____________________</span></div>
    <div className="button-row no-print"><button className="button primary" onClick={printThermalReceipt}><Printer size={15} /> Cetak thermal</button><button className="button secondary" onClick={() => printReceipt()}><Printer size={15} /> Cetak / simpan PDF</button><button className="button secondary" onClick={onClose}>Tutup</button></div>
  </section></div>
}

function App() {
  const [authState, setAuthState] = useState(null)
  const [authError, setAuthError] = useState('')
  const [user, setUser] = useState(null)
  const [data, setData] = useState(null)
  const [page, setPage] = useState('Ringkasan')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedRental, setSelectedRental] = useState(null)
  const [rentalDraft, setRentalDraft] = useState(null)
  const [updateStatus, setUpdateStatus] = useState({ state: 'unavailable' })

  useEffect(() => {
    window.rentalApi.getAuthState().then(setAuthState).catch((error) => setAuthError(error.message || 'Database tidak dapat dibuka.'))
  }, [])

  useEffect(() => {
    let active = true
    const unsubscribe = window.rentalApi.onUpdateStatus(setUpdateStatus)
    window.rentalApi.getUpdateStatus()
      .then((status) => { if (active) setUpdateStatus(status) })
      .catch(() => { if (active) setUpdateStatus({ state: 'error', message: 'Status pembaruan tidak dapat dimuat.' }) })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  const loadData = async (token) => {
    const next = await window.rentalApi.getData(token)
    setData(next)
  }

  const authenticated = async (session) => {
    const next = await window.rentalApi.getData(session.token)
    setUser(session)
    setData(next)
    setPage(hasAdminAccess(session.role) ? 'Ringkasan' : 'Sewa Baru')
    setAuthState({ setupRequired: false })
    setAuthError('')
  }

  const execute = async (operation, successMessage) => {
    setBusy(true)
    try {
      const result = await operation()
      if (user?.token) await loadData(user.token)
      if (successMessage && result !== null && result !== false) setNotice(successMessage)
      return result === undefined ? true : result
    } catch (error) {
      setNotice(error.message || 'Tindakan tidak dapat diselesaikan.')
      return null
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    try {
      await window.rentalApi.logout(user.token)
      setUser(null)
      setData(null)
      setSelectedRental(null)
      setAuthState({ setupRequired: false })
    } catch (error) {
      setNotice(error.message || 'Tidak dapat keluar dari akun.')
    }
  }

  const checkForUpdates = async () => {
    setUpdateStatus({ state: 'checking' })
    try {
      const status = await window.rentalApi.checkForUpdates()
      if (status.state === 'unavailable') setUpdateStatus(status)
    } catch (error) {
      setUpdateStatus({ state: 'error', message: error.message || 'Pemeriksaan pembaruan gagal.' })
    }
  }

  const installUpdate = async () => {
    try {
      await window.rentalApi.installUpdate()
    } catch (error) {
      setUpdateStatus({ state: 'error', message: error.message || 'Pembaruan tidak dapat dipasang.' })
    }
  }

  const updateText = {
    checking: 'Memeriksa update…',
    available: `Update ${updateStatus.version || ''} ditemukan`,
    downloading: `Mengunduh update ${updateStatus.percent || 0}%`,
    downloaded: `Update ${updateStatus.version || ''} siap dipasang`,
    current: 'Aplikasi sudah terbaru',
    error: updateStatus.message || 'Pemeriksaan update gagal',
  }[updateStatus.state]

  const navigation = useMemo(() => {
    const items = hasAdminAccess(user?.role)
      ? [
          ['Ringkasan', LayoutDashboard], ['Unit iPhone', Smartphone], ['Pelanggan', Users],
          ['Sewa Baru', Plus], ['Transaksi & Riwayat', ClipboardList], ['Pengembalian', ClipboardCheck],
          ['Kalender', CalendarDays], ['Riwayat & Laporan', BarChart3], ['Maintenance', Wrench],
          ['Pengguna & Aktivitas', ShieldCheck], ['Printer Thermal', Printer],
        ]
      : [['Unit iPhone', Smartphone], ['Sewa Baru', Plus], ['Transaksi & Riwayat', ClipboardList], ['Pengembalian', ClipboardCheck], ['Kalender', CalendarDays]]
    return items
  }, [user?.role])

  if (!authState) return <div className="loading-screen"><span className="brand-icon"><Smartphone size={20} /></span>{authError ? <span>{authError}</span> : <span>Menyiapkan Aumi Sewa iPhone…</span>}</div>
  if (!user || !data) return <LoginPanel setupRequired={authState.setupRequired} recoveryMode={authState.recoveryMode} onAuthenticated={authenticated} />

  const selectRental = (rental) => setSelectedRental(rental)
  let content
  switch (page) {
    case 'Unit iPhone': content = <Devices data={data} execute={execute} token={user.token} busy={busy} />; break
    case 'Pelanggan': content = hasAdminAccess(user.role) ? <Customers data={data} execute={execute} token={user.token} notify={setNotice} busy={busy} /> : null; break
    case 'Sewa Baru': content = <NewRental data={data} execute={execute} token={user.token} role={user.role} busy={busy} onSelectRental={selectRental} notify={setNotice} prefill={rentalDraft} onComplete={() => setRentalDraft(null)} />; break
    case 'Transaksi & Riwayat': content = <Rentals data={data} execute={execute} token={user.token} role={user.role} busy={busy} onSelectRental={selectRental} />; break
    case 'Pengembalian': content = <Returns data={data} execute={execute} token={user.token} notify={setNotice} busy={busy} />; break
    case 'Kalender': content = <><Reservations data={data} execute={execute} token={user.token} role={user.role} busy={busy} onConvert={(reservation) => { setRentalDraft(reservation); setPage('Sewa Baru') }} /><Calendar data={data} onSelectRental={selectRental} /></>; break
    case 'Riwayat & Laporan': content = hasAdminAccess(user.role) ? <Reports data={data} execute={execute} token={user.token} role={user.role} /> : null; break
    case 'Maintenance': content = hasAdminAccess(user.role) ? <Maintenance data={data} execute={execute} token={user.token} busy={busy} /> : null; break
    case 'Pengguna & Aktivitas': content = hasAdminAccess(user.role) ? <UsersPage data={data} execute={execute} token={user.token} currentUser={user} busy={busy} /> : null; break
    case 'Printer Thermal': content = hasAdminAccess(user.role) ? <PrinterSettings token={user.token} execute={execute} busy={busy} /> : null; break
    default: content = hasAdminAccess(user.role)
      ? <Dashboard data={data} onPage={setPage} onSelectRental={selectRental} />
      : <NewRental data={data} execute={execute} token={user.token} role={user.role} busy={busy} onSelectRental={selectRental} notify={setNotice} prefill={rentalDraft} onComplete={() => setRentalDraft(null)} />
  }

  return <div className={`app-shell ${selectedRental ? 'printing-receipt' : ''}`}>
    <aside className="sidebar">
      <div className="brand-lockup sidebar-brand"><span className="brand-icon"><Smartphone size={21} /></span><span><b>Aumi Sewa iPhone</b><small>IPHONE RENTAL</small></span></div>
      <div className="nav-caption">MENU UTAMA</div><nav>{navigation.map(([name, Icon]) => <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => setPage(name)}><Icon size={17} /><span>{name}</span>{page === name && <i />}</button>)}</nav>
      <div className="sidebar-bottom"><div className="security-card"><ShieldCheck size={17} /><b>Data tersimpan lokal</b><span>SQLite · {roleLabel(user.role)}</span></div><button className="user-card" onClick={logout}><span className="avatar">{user.username.slice(0, 1).toUpperCase()}</span><span className="user-caption"><b>{user.username}</b><small>{roleLabel(user.role)}</small></span><LogOut size={16} /></button></div>
    </aside>
    <main className="main-area"><header className="topbar"><div className="breadcrumb">Aumi Sewa iPhone <span>/</span> <b>{page}</b></div><div className="topbar-right"><span className="status-dot" /> Tersimpan otomatis
      {updateStatus.state !== 'unavailable' && <div className="update-controls"><span>{updateText}</span>{updateStatus.state === 'downloaded'
        ? <button className="button primary" onClick={installUpdate}><Download size={13} /> Pasang</button>
        : <button className="button secondary" onClick={checkForUpdates} disabled={['checking', 'downloading'].includes(updateStatus.state)}><RefreshCw size={13} /> Cek update</button>}</div>}
      <span className="top-avatar">{user.username.slice(0, 1).toUpperCase()}</span></div></header>
      <div className="content page-transition" key={page}>{content}</div>
    </main>
    {notice && <div className="toast" role="status"><CheckCircle2 size={17} />{notice}<button className="icon-button" aria-label="Tutup notifikasi" onClick={() => setNotice('')}><X size={15} /></button></div>}
    {selectedRental && <RentalReceipt rental={data.rentals.find((item) => item.id === selectedRental.id) || selectedRental} data={data} onClose={() => setSelectedRental(null)} token={user.token} notify={setNotice} />}
  </div>
}

export default App
