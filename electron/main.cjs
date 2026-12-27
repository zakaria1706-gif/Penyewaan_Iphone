const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require('electron')
const crypto = require('node:crypto')
const fsSync = require('node:fs')
const fs = require('node:fs/promises')
const path = require('node:path')
const { autoUpdater } = require('electron-updater')
const { createReportWorkbook } = require('../shared/report-workbook.cjs')
const { migrateHourlyRentalSchema } = require('../shared/hourly-schema-migration.cjs')
const { migrateProductFeatures } = require('../shared/product-feature-migration.cjs')
const { migrateUserRoles } = require('../shared/user-role-migration.cjs')
const { effectiveRole, hasRole } = require('../shared/user-role-policy.cjs')
const { deleteRentalRecords, deleteReservationRecord } = require('../shared/transaction-deletion.cjs')
const { passwordMaterial, resetAdminCredentials, validateNewPassword } = require('../shared/admin-password-recovery.cjs')
const { SerialPort } = require('serialport')
const { createThermalReceipt } = require('../shared/thermal-receipt.cjs')

const userSessions = new Map()
const failedLogins = new Map()
const adminRecoveryFlag = '--recover-admin-password'
const paymentMethods = new Set(['cash', 'transfer', 'qris', 'card'])
const deviceStatuses = new Set(['available', 'maintenance', 'damaged', 'lost'])
const attachmentNamePattern = /^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$/i
let database
let sql
let rentalDomain
let mainWindow
let transactionQueue = Promise.resolve()
let updateStatus = { state: 'unavailable' }
let recoveryCompleted = false

const currentUserDataPath = app.getPath('userData')
const userDataCandidates = [
  currentUserDataPath,
  path.join(app.getPath('appData'), 'SewaPhone'),
  path.join(app.getPath('appData'), 'kasirku-desktop'),
  path.join(app.getPath('appData'), 'Aumi Sewa iPhone'),
]
const existingUserDataPath = userDataCandidates.find((candidate) => (
  fsSync.existsSync(path.join(candidate, 'iphone-rental.sqlite'))
))
if (existingUserDataPath && existingUserDataPath !== currentUserDataPath) {
  app.setPath('userData', existingUserDataPath)
}

const databasePath = () => path.join(app.getPath('userData'), 'iphone-rental.sqlite')
const attachmentDirectory = () => path.join(app.getPath('userData'), 'attachments')

const schema = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'cashier')),
    is_super_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_super_admin IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL,
    identity_number TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    emergency_contact TEXT NOT NULL DEFAULT '',
    identity_photo TEXT,
    identity_photo_label TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'archived')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY,
    model TEXT NOT NULL,
    capacity_gb INTEGER NOT NULL CHECK (capacity_gb > 0),
    color TEXT NOT NULL,
    imei TEXT NOT NULL UNIQUE,
    serial_number TEXT NOT NULL DEFAULT '',
    condition TEXT NOT NULL DEFAULT 'good' CHECK (condition IN ('good', 'minor_damage', 'damaged')),
    battery_health INTEGER NOT NULL CHECK (battery_health BETWEEN 1 AND 100),
    rate_day INTEGER NOT NULL CHECK (rate_day >= 0),
    rate_week INTEGER NOT NULL CHECK (rate_week >= 0),
    rate_month INTEGER NOT NULL CHECK (rate_month >= 0),
    rate_hour INTEGER NOT NULL DEFAULT 0 CHECK (rate_hour >= 0),
    rate_six_hour INTEGER NOT NULL DEFAULT 0 CHECK (rate_six_hour >= 0),
    rate_twelve_hour INTEGER NOT NULL DEFAULT 0 CHECK (rate_twelve_hour >= 0),
    deposit_amount INTEGER NOT NULL CHECK (deposit_amount >= 0),
    accessories TEXT NOT NULL DEFAULT '',
    base_status TEXT NOT NULL DEFAULT 'available' CHECK (base_status IN ('available', 'maintenance', 'damaged', 'lost')),
    notes TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rentals (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    reservation_id INTEGER REFERENCES reservations(id),
    start_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    start_at TEXT NOT NULL,
    due_at TEXT NOT NULL,
    actual_return_date TEXT,
    actual_return_at TEXT,
    duration_days INTEGER NOT NULL CHECK (duration_days > 0),
    duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
    billing_interval_minutes INTEGER NOT NULL DEFAULT 0 CHECK (billing_interval_minutes IN (0, 360)),
    rental_type TEXT NOT NULL DEFAULT 'standard' CHECK (rental_type IN ('standard', 'hourly')),
    schedule_mode TEXT NOT NULL DEFAULT 'all_day' CHECK (schedule_mode IN ('all_day', 'time')),
    rental_package TEXT,
    rate_period TEXT NOT NULL CHECK (rate_period IN ('day', 'week', 'month')),
    rate_amount INTEGER NOT NULL CHECK (rate_amount >= 0),
    subtotal INTEGER NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    rent_total INTEGER NOT NULL CHECK (rent_total >= 0),
    deposit_amount INTEGER NOT NULL CHECK (deposit_amount >= 0),
    deposit_paid INTEGER NOT NULL DEFAULT 0 CHECK (deposit_paid >= 0),
    down_payment INTEGER NOT NULL DEFAULT 0 CHECK (down_payment >= 0),
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'transfer', 'qris', 'card')),
    agreement_notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'returned', 'cancelled')),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rental_items (
    id INTEGER PRIMARY KEY,
    rental_id INTEGER NOT NULL REFERENCES rentals(id),
    device_id INTEGER NOT NULL REFERENCES devices(id),
    model_snapshot TEXT NOT NULL,
    imei_snapshot TEXT NOT NULL,
    capacity_snapshot INTEGER NOT NULL,
    color_snapshot TEXT NOT NULL,
    daily_rate_snapshot INTEGER NOT NULL,
    hourly_rate_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (hourly_rate_snapshot >= 0),
    six_hour_rate_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (six_hour_rate_snapshot >= 0),
    twelve_hour_rate_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (twelve_hour_rate_snapshot >= 0),
    accessories_snapshot TEXT NOT NULL DEFAULT '',
    UNIQUE (rental_id, device_id)
  );
  CREATE TABLE IF NOT EXISTS rental_extensions (
    id INTEGER PRIMARY KEY,
    rental_id INTEGER NOT NULL REFERENCES rentals(id),
    extension_period TEXT NOT NULL CHECK (extension_period IN ('six_hour', 'twelve_hour', 'day')),
    added_minutes INTEGER NOT NULL CHECK (added_minutes > 0),
    amount INTEGER NOT NULL CHECK (amount > 0),
    paid_amount INTEGER NOT NULL CHECK (paid_amount >= 0 AND paid_amount <= amount),
    previous_due_at TEXT NOT NULL,
    new_due_at TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    rental_id INTEGER NOT NULL REFERENCES rentals(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    kind TEXT NOT NULL CHECK (kind IN ('rent', 'deposit', 'late_fee', 'damage_fee', 'deposit_refund')),
    method TEXT NOT NULL CHECK (method IN ('cash', 'transfer', 'qris', 'card')),
    paid_at TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS returns (
    id INTEGER PRIMARY KEY,
    rental_id INTEGER NOT NULL UNIQUE REFERENCES rentals(id),
    returned_at TEXT NOT NULL,
    condition TEXT NOT NULL CHECK (condition IN ('good', 'minor_damage', 'damaged', 'lost')),
    imei_checked INTEGER NOT NULL CHECK (imei_checked IN (0, 1)),
    accessories_checked INTEGER NOT NULL CHECK (accessories_checked IN (0, 1)),
    photo_name TEXT,
    photo_label TEXT,
    late_fee INTEGER NOT NULL DEFAULT 0 CHECK (late_fee >= 0),
    damage_fee INTEGER NOT NULL DEFAULT 0 CHECK (damage_fee >= 0),
    deposit_deduction INTEGER NOT NULL DEFAULT 0 CHECK (deposit_deduction >= 0),
    deposit_refund INTEGER NOT NULL DEFAULT 0 CHECK (deposit_refund >= 0),
    extra_paid INTEGER NOT NULL DEFAULT 0 CHECK (extra_paid >= 0),
    outstanding_fee INTEGER NOT NULL DEFAULT 0 CHECK (outstanding_fee >= 0),
    device_status TEXT NOT NULL CHECK (device_status IN ('available', 'maintenance', 'damaged', 'lost')),
    notes TEXT NOT NULL DEFAULT '',
    checked_by INTEGER NOT NULL REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    device_id INTEGER NOT NULL REFERENCES devices(id),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    schedule_mode TEXT NOT NULL DEFAULT 'all_day' CHECK (schedule_mode IN ('all_day', 'time')),
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'fulfilled')),
    notes TEXT NOT NULL DEFAULT '',
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS maintenance (
    id INTEGER PRIMARY KEY,
    device_id INTEGER NOT NULL REFERENCES devices(id),
    description TEXT NOT NULL,
    cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0),
    started_at TEXT NOT NULL,
    completed_at TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed')),
    created_by INTEGER NOT NULL REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rentals_customer ON rentals(customer_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_rentals_dates ON rentals(start_date, due_date, status);
  CREATE INDEX IF NOT EXISTS idx_reservations_device_dates ON reservations(device_id, start_date, end_date, status);
  CREATE INDEX IF NOT EXISTS idx_payments_rental ON payments(rental_id, kind);
  CREATE INDEX IF NOT EXISTS idx_rental_extensions_rental ON rental_extensions(rental_id, created_at);
  PRAGMA user_version = 4;
`

function all(query, parameters = []) {
  const statement = database.prepare(query)
  try {
    statement.bind(parameters)
    const result = []
    while (statement.step()) result.push(statement.getAsObject())
    return result
  } finally {
    statement.free()
  }
}

function one(query, parameters = []) {
  return all(query, parameters)[0] || null
}

function run(query, parameters = []) {
  database.run(query, parameters)
}

function insertId() {
  return one('SELECT last_insert_rowid() AS id').id
}

async function persistDatabase() {
  const file = databasePath()
  const tempFile = `${file}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(tempFile, Buffer.from(database.export()))
  await fs.rename(tempFile, file)
}

function transaction(callback) {
  const operation = transactionQueue.then(async () => {
    const previous = database.export()
    database.run('BEGIN IMMEDIATE')
    let committed = false
    try {
      const result = callback()
      database.run('COMMIT')
      committed = true
      await persistDatabase()
      return result
    } catch (error) {
      if (!committed) {
        try {
          database.run('ROLLBACK')
        } catch (rollbackError) {
          console.error('Gagal membatalkan transaksi SQLite:', rollbackError)
        }
      }
      database.close()
      database = new sql.Database(previous)
      database.run('PRAGMA foreign_keys = ON')
      throw error
    }
  })
  transactionQueue = operation.then(() => undefined, () => undefined)
  return operation
}

async function initializeDatabase() {
  const initSqlJs = require('sql.js')
  sql = await initSqlJs({
    locateFile: (file) => path.join(path.dirname(require.resolve('sql.js')), file),
  })
  const file = databasePath()
  try {
    database = new sql.Database(new Uint8Array(await fs.readFile(file)))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    database = new sql.Database()
  }
  database.run(schema)
  migrateHourlyRentalSchema(database)
  migrateProductFeatures(database)
  migrateUserRoles(database)
  await persistDatabase()
  rentalDomain = await import('../shared/rental-domain.js')
}

function text(value, label, { required = false, max = 500 } = {}) {
  if (typeof value !== 'string') throw new Error(`${label} tidak valid.`)
  const normalized = value.trim()
  if ((required && !normalized) || normalized.length > max) throw new Error(`${label} wajib diisi (maksimal ${max} karakter).`)
  return normalized
}

function integer(value, label, { min = 0, max = 1000000000000 } = {}) {
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error(`${label} tidak valid.`)
  return parsed
}

function validDate(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))) {
    throw new Error(`${label} tidak valid.`)
  }
  const parsed = new Date(`${value}T00:00:00.000Z`)
  if (parsed.toISOString().slice(0, 10) !== value) throw new Error(`${label} tidak valid.`)
  return value
}

function validateMethod(method) {
  if (!paymentMethods.has(method)) throw new Error('Pilih metode pembayaran yang valid.')
  return method
}

function requireSession(event, token, roles = ['admin', 'cashier']) {
  const session = userSessions.get(token)
  const authorized = session && hasRole(session.role, roles)
  if (!session || session.webContentsId !== event.sender.id || !authorized) {
    throw new Error('Sesi tidak valid atau Anda tidak memiliki izin untuk tindakan ini.')
  }
  const account = one('SELECT active, role, is_super_admin FROM users WHERE id = ?', [session.userId])
  const currentRole = account && effectiveRole(account)
  if (!account || !account.active || currentRole !== session.role) {
    userSessions.delete(token)
    throw new Error('Akun tidak aktif atau sesi telah dicabut. Silakan masuk kembali.')
  }
  return session
}

function requireSuperAdmin(event, token) {
  const session = requireSession(event, token)
  if (session.role !== 'super_admin') throw new Error('Tindakan ini hanya dapat dilakukan oleh super admin.')
  return session
}

function logActivity(session, action, entity, entityId, details = '') {
  run(
    'INSERT INTO activity_logs (user_id, action, entity, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [session?.userId ?? null, action, entity, entityId == null ? null : String(entityId), details.slice(0, 300), new Date().toISOString()],
  )
}

function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function currentDateTimeKey() {
  const date = new Date()
  return `${todayKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function validDateTime(value, label) {
  if (typeof value !== 'string') throw new Error(`${label} tidak valid.`)
  try {
    rentalDomain.validateLocalDateTime(value)
  } catch {
    throw new Error(`${label} tidak valid.`)
  }
  return value
}

async function validateAttachment(name, label) {
  if (!name) return
  if (!attachmentNamePattern.test(name)) throw new Error(`${label} tidak valid.`)
  try {
    await fs.access(path.join(attachmentDirectory(), name))
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`${label} tidak ditemukan di penyimpanan aplikasi.`)
    throw error
  }
}

function createSession(event, user) {
  const token = crypto.randomUUID()
  const role = effectiveRole(user)
  userSessions.set(token, {
    webContentsId: event.sender.id,
    userId: user.id,
    username: user.username,
    role,
  })
  return { token, username: user.username, role }
}

function checkLoginThrottle(username) {
  const key = username.toLowerCase()
  const entry = failedLogins.get(key)
  if (entry && entry.count >= 5 && Date.now() - entry.startedAt < 60000) {
    throw new Error('Terlalu banyak percobaan masuk. Coba lagi dalam satu menit.')
  }
  if (entry && Date.now() - entry.startedAt >= 60000) failedLogins.delete(key)
}

function recordLoginFailure(username) {
  const key = username.toLowerCase()
  const current = failedLogins.get(key)
  if (!current || Date.now() - current.startedAt >= 60000) {
    failedLogins.set(key, { count: 1, startedAt: Date.now() })
  } else {
    current.count += 1
  }
}

function availableForPeriod(deviceId, startAt, endAt, scheduleMode, ignoreReservationId = null, ignoreRentalId = null) {
  const device = one('SELECT * FROM devices WHERE id = ? AND archived = 0', [deviceId])
  if (!device || device.base_status !== 'available') return false
  const rentals = all(
    `SELECT r.id, r.start_at, r.due_at, r.schedule_mode FROM rentals r
     JOIN rental_items i ON i.rental_id = r.id WHERE i.device_id = ? AND r.status = 'active'
     AND (? IS NULL OR r.id != ?)`,
    [deviceId, ignoreRentalId, ignoreRentalId],
  )
  if (rentals.some((rental) => rentalDomain.schedulesOverlap(
    startAt, endAt, scheduleMode, rental.start_at, rental.due_at, rental.schedule_mode,
  ))) return false
  const reservations = all(
    `SELECT id, start_at, end_at, schedule_mode FROM reservations
     WHERE device_id = ? AND status = 'confirmed' AND (? IS NULL OR id != ?)`,
    [deviceId, ignoreReservationId, ignoreReservationId],
  )
  return !reservations.some((reservation) => rentalDomain.schedulesOverlap(
    startAt, endAt, scheduleMode, reservation.start_at, reservation.end_at, reservation.schedule_mode,
  ))
}

function activeRental(rentalId) {
  const rental = one('SELECT * FROM rentals WHERE id = ?', [rentalId])
  if (!rental || !['active', 'returned'].includes(rental.status)) throw new Error('Transaksi sewa tidak ditemukan.')
  return rental
}

function readData(event, token) {
  const session = requireSession(event, token)
  const today = todayKey()
  const now = currentDateTimeKey()
  const devices = all(
    `SELECT id, model, capacity_gb, color, imei, serial_number, condition, battery_health,
     rate_day, rate_week, rate_month, rate_hour, rate_six_hour, rate_twelve_hour,
     accessories, base_status, notes, archived, created_at
     FROM devices WHERE archived = 0 ORDER BY model, capacity_gb, color, imei`,
  )
  const rentals = all('SELECT * FROM rentals ORDER BY created_at DESC').map((rental) => {
    const items = all(
      `SELECT i.*, i.model_snapshot AS model, i.imei_snapshot AS imei,
       i.capacity_snapshot AS capacity_gb, i.color_snapshot AS color,
       i.daily_rate_snapshot AS rate_day, i.six_hour_rate_snapshot AS rate_six_hour,
       i.twelve_hour_rate_snapshot AS rate_twelve_hour,
       i.accessories_snapshot AS accessories
       FROM rental_items i JOIN devices d ON d.id = i.device_id WHERE i.rental_id = ?`,
      [rental.id],
    )
    const customer = session.role !== 'cashier'
      ? one('SELECT id, full_name, phone, identity_number FROM customers WHERE id = ?', [rental.customer_id])
      : one('SELECT id, full_name, phone FROM customers WHERE id = ?', [rental.customer_id])
    const { deposit_amount, deposit_paid, ...visibleRental } = rental
    return {
      ...visibleRental,
      customer,
      items,
      overdue: rental.status === 'active' && (rental.schedule_mode === 'time' ? rental.due_at < now : rental.due_date < today),
      paidRent: one("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = 'rent'", [rental.id]).total,
      paidDeposit: one("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = 'deposit'", [rental.id]).total,
      paidLateFee: one("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = 'late_fee'", [rental.id]).total,
      paidDamageFee: one("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = 'damage_fee'", [rental.id]).total,
    }
  })
  for (const device of devices) {
    const currentRental = one(
      `SELECT r.start_date, r.due_date, r.start_at, r.due_at, r.schedule_mode
       FROM rentals r JOIN rental_items i ON i.rental_id = r.id
       WHERE i.device_id = ? AND r.status = 'active'
       AND ((r.schedule_mode = 'time' AND r.due_at >= ?) OR (r.schedule_mode = 'all_day' AND r.due_date >= ?))
       ORDER BY r.start_at LIMIT 1`,
      [device.id, now, today],
    )
    const overdueRental = one(
      `SELECT r.id FROM rentals r JOIN rental_items i ON i.rental_id = r.id
       WHERE i.device_id = ? AND r.status = 'active'
       AND ((r.schedule_mode = 'time' AND r.due_at < ?) OR (r.schedule_mode = 'all_day' AND r.due_date < ?)) LIMIT 1`,
      [device.id, now, today],
    )
    const currentReservation = one(
      `SELECT id FROM reservations WHERE device_id = ? AND status = 'confirmed' AND
       ((schedule_mode = 'time' AND end_at > ?)
        OR (schedule_mode = 'all_day' AND start_date <= ? AND end_date >= ?)) LIMIT 1`,
      [now, today, today],
    )
    device.status = device.base_status
    if (device.base_status === 'available') {
      if (overdueRental) device.status = 'overdue'
      else if (currentRental && (currentRental.schedule_mode === 'time' ? currentRental.start_at <= now : currentRental.start_date <= today)) device.status = 'rented'
      else if (currentRental || currentReservation) device.status = 'reserved'
    }
    device.status_label = device.status
  }
  const response = {
    devices,
    customers: session.role !== 'cashier'
      ? all('SELECT * FROM customers WHERE status != ? ORDER BY full_name', ['archived'])
      : all('SELECT id, full_name, phone, status FROM customers WHERE status != ? ORDER BY full_name', ['archived']),
    customerLookup: all('SELECT id, full_name, identity_number, phone, status FROM customers ORDER BY full_name'),
    rentals,
    payments: session.role !== 'cashier'
      ? all("SELECT * FROM payments WHERE kind NOT IN ('deposit', 'deposit_refund') ORDER BY paid_at DESC")
      : [],
    returns: all(
      `SELECT id, rental_id, returned_at, condition, late_fee, damage_fee, deposit_deduction,
       extra_paid, outstanding_fee, device_status, photo_name, photo_label, notes
       FROM returns ORDER BY returned_at DESC`,
    ),
    rentalExtensions: all('SELECT * FROM rental_extensions ORDER BY created_at DESC'),
    reservations: all('SELECT id, code, customer_id, device_id, start_date, end_date, start_at, end_at, schedule_mode, status, notes FROM reservations ORDER BY start_at'),
    maintenance: all(
      `SELECT m.*, d.model, d.imei FROM maintenance m JOIN devices d ON d.id = m.device_id ORDER BY m.started_at DESC`,
    ),
  }
  if (session.role !== 'cashier') {
    response.users = all(
      "SELECT id, username, CASE WHEN is_super_admin = 1 THEN 'super_admin' ELSE role END AS role, active, created_at FROM users ORDER BY username",
    )
    response.activityLogs = all(
      `SELECT l.*, u.username FROM activity_logs l LEFT JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC LIMIT 100`,
    ).filter((log) => !/^deposit(?:_refund)?:/i.test(log.details))
  }
  return response
}

async function setupAdmin(event, { username, password }) {
  const normalizedUsername = text(username, 'Username', { required: true, max: 32 })
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(normalizedUsername)) throw new Error('Username harus 3–32 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.')
  validateNewPassword(password)
  const { salt, hash } = passwordMaterial(password)
  const user = await transaction(() => {
    if (one('SELECT id FROM users LIMIT 1')) throw new Error('Akun admin sudah pernah dibuat.')
    run(
      'INSERT INTO users (username, password_hash, password_salt, role, is_super_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [normalizedUsername, hash, salt, 'admin', 1, new Date().toISOString()],
    )
    const created = one('SELECT id, username, role, is_super_admin FROM users WHERE id = last_insert_rowid()')
    logActivity({ userId: created.id }, 'Membuat akun awal', 'user', created.id)
    return created
  })
  return createSession(event, user)
}

async function resetAdminPassword(event, credentials) {
  if (!app.isPackaged || !process.argv.includes(adminRecoveryFlag) || recoveryCompleted) {
    throw new Error('Mode pemulihan tidak aktif.')
  }
  if (!mainWindow || event.sender.id !== mainWindow.webContents.id) {
    throw new Error('Pemulihan hanya dapat dilakukan dari jendela aplikasi lokal.')
  }
  const result = await transaction(() => resetAdminCredentials(database, credentials))
  recoveryCompleted = true
  return result
}

async function login(event, { username, password }) {
  const normalizedUsername = text(username, 'Username', { required: true, max: 32 })
  checkLoginThrottle(normalizedUsername)
  const user = one('SELECT * FROM users WHERE username = ? COLLATE NOCASE AND active = 1', [normalizedUsername])
  const supplied = typeof password === 'string' ? password : ''
  if (supplied.length > 200) throw new Error('Username atau password salah.')
  const expectedHash = user?.password_hash || '0'.repeat(128)
  const salt = user?.password_salt || '0'.repeat(32)
  const actualHash = crypto.scryptSync(supplied, salt, 64).toString('hex')
  const valid = crypto.timingSafeEqual(Buffer.from(actualHash, 'hex'), Buffer.from(expectedHash, 'hex'))
  if (!user || !valid) {
    recordLoginFailure(normalizedUsername)
    throw new Error('Username atau password salah.')
  }
  failedLogins.delete(normalizedUsername.toLowerCase())
  const session = createSession(event, user)
  try {
    await transaction(() => logActivity({ userId: user.id }, 'Login', 'session', session.token))
  } catch (error) {
    userSessions.delete(session.token)
    throw error
  }
  return session
}

async function saveDevice(event, { token, device }) {
  const session = requireSession(event, token)
  const values = {
    model: text(device.model, 'Model', { required: true, max: 80 }),
    capacity: integer(device.capacity_gb, 'Kapasitas', { min: 1, max: 2048 }),
    color: text(device.color, 'Warna', { required: true, max: 60 }),
    imei: text(device.imei, 'IMEI', { required: true, max: 40 }),
    serial: text(device.serial_number || '', 'Nomor seri', { max: 80 }),
    condition: device.condition,
    battery: integer(device.battery_health, 'Kesehatan baterai', { min: 1, max: 100 }),
    rateDay: integer(device.rate_day, 'Tarif harian'),
    rateHour: integer(device.rate_hour, 'Tarif per jam'),
    rateSixHour: integer(device.rate_six_hour, 'Tarif per 6 jam'),
    rateTwelveHour: integer(device.rate_twelve_hour, 'Tarif per 12 jam'),
    rateWeek: integer(device.rate_week, 'Tarif mingguan'),
    rateMonth: integer(device.rate_month, 'Tarif bulanan'),
    accessories: text(device.accessories || '', 'Aksesori', { max: 500 }),
    baseStatus: device.base_status || 'available',
    notes: text(device.notes || '', 'Catatan', { max: 1000 }),
  }
  if (!['good', 'minor_damage', 'damaged'].includes(values.condition)) throw new Error('Pilih kondisi unit yang valid.')
  if (!deviceStatuses.has(values.baseStatus)) throw new Error('Status unit tidak valid.')
  const id = device.id ? integer(device.id, 'ID unit', { min: 1 }) : null
  await transaction(() => {
    if (one('SELECT id FROM devices WHERE imei = ? AND (? IS NULL OR id != ?)', [values.imei, id, id])) {
      throw new Error('IMEI ini sudah terdaftar pada unit lain.')
    }
    if (id) {
      if (!one('SELECT id FROM devices WHERE id = ? AND archived = 0', [id])) throw new Error('Unit tidak ditemukan.')
      if (one("SELECT id FROM rentals r JOIN rental_items i ON i.rental_id = r.id WHERE i.device_id = ? AND r.status = 'active'", [id]) && values.baseStatus !== 'available') {
        throw new Error('Status dasar unit yang sedang disewa tidak dapat diubah.')
      }
      if (values.baseStatus === 'available' && one("SELECT id FROM maintenance WHERE device_id = ? AND status = 'open'", [id])) {
        throw new Error('Selesaikan catatan maintenance aktif sebelum mengubah status unit menjadi tersedia.')
      }
      run(
        `UPDATE devices SET model=?, capacity_gb=?, color=?, imei=?, serial_number=?, condition=?, battery_health=?,
         rate_day=?, rate_hour=?, rate_six_hour=?, rate_twelve_hour=?, rate_week=?, rate_month=?, accessories=?, base_status=?, notes=? WHERE id=?`,
        [values.model, values.capacity, values.color, values.imei, values.serial, values.condition, values.battery, values.rateDay, values.rateHour, values.rateSixHour, values.rateTwelveHour, values.rateWeek, values.rateMonth, values.accessories, values.baseStatus, values.notes, id],
      )
    } else {
      run(
        `INSERT INTO devices (model,capacity_gb,color,imei,serial_number,condition,battery_health,rate_day,rate_hour,rate_six_hour,rate_twelve_hour,rate_week,rate_month,deposit_amount,accessories,base_status,notes,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?)`,
        [values.model, values.capacity, values.color, values.imei, values.serial, values.condition, values.battery, values.rateDay, values.rateHour, values.rateSixHour, values.rateTwelveHour, values.rateWeek, values.rateMonth, values.accessories, values.baseStatus, values.notes, new Date().toISOString()],
      )
    }
    logActivity(session, id ? 'Mengubah unit' : 'Menambahkan unit', 'device', id || insertId())
  })
}

async function archiveDevice(event, { token, id }) {
  const session = requireSession(event, token)
  const deviceId = integer(id, 'ID unit', { min: 1 })
  await transaction(() => {
    if (!one('SELECT id FROM devices WHERE id = ? AND archived = 0', [deviceId])) throw new Error('Unit tidak ditemukan.')
    if (one("SELECT id FROM rentals r JOIN rental_items i ON i.rental_id = r.id WHERE i.device_id = ? AND r.status = 'active'", [deviceId])) throw new Error('Unit yang sedang disewa tidak dapat diarsipkan.')
    if (one("SELECT id FROM reservations WHERE device_id = ? AND status = 'confirmed'", [deviceId])) throw new Error('Batalkan reservasi aktif unit ini terlebih dahulu.')
    run('UPDATE devices SET archived = 1 WHERE id = ?', [deviceId])
    logActivity(session, 'Mengarsipkan unit', 'device', deviceId)
  })
}

async function saveCustomer(event, { token, customer }) {
  const session = requireSession(event, token, ['admin'])
  const values = {
    fullName: text(customer.full_name, 'Nama lengkap', { required: true, max: 120 }),
    identity: text(customer.identity_number, 'Nomor identitas', { required: true, max: 60 }),
    phone: text(customer.phone, 'Nomor telepon', { required: true, max: 40 }),
    address: text(customer.address || '', 'Alamat', { max: 500 }),
    emergency: text(customer.emergency_contact || '', 'Kontak darurat', { max: 120 }),
    photo: text(customer.identity_photo || '', 'Foto identitas', { max: 80 }),
    photoLabel: text(customer.identity_photo_label || '', 'Nama foto identitas', { max: 180 }),
    status: customer.status || 'active',
  }
  if (!['active', 'blocked'].includes(values.status)) throw new Error('Status pelanggan tidak valid.')
  await validateAttachment(values.photo, 'Dokumen identitas')
  const id = customer.id ? integer(customer.id, 'ID pelanggan', { min: 1 }) : null
  await transaction(() => {
    if (id) {
      if (!one('SELECT id FROM customers WHERE id = ?', [id])) throw new Error('Pelanggan tidak ditemukan.')
      run(
        `UPDATE customers SET full_name=?, identity_number=?, phone=?, address=?, emergency_contact=?, identity_photo=?, identity_photo_label=?, status=? WHERE id=?`,
        [values.fullName, values.identity, values.phone, values.address, values.emergency, values.photo || null, values.photoLabel || null, values.status, id],
      )
    } else {
      run(
        `INSERT INTO customers (full_name,identity_number,phone,address,emergency_contact,identity_photo,identity_photo_label,status,created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [values.fullName, values.identity, values.phone, values.address, values.emergency, values.photo || null, values.photoLabel || null, values.status, new Date().toISOString()],
      )
    }
    logActivity(session, id ? 'Mengubah pelanggan' : 'Menambahkan pelanggan', 'customer', id || insertId())
  })
}

async function createRentalCustomer(event, { token, customer }) {
  const session = requireSession(event, token)
  const fullName = text(customer.full_name, 'Nama lengkap', { required: true, max: 120 })
  const identity = text(customer.identity_number, 'NIK', { required: true, max: 16 })
  if (!/^\d{16}$/.test(identity)) throw new Error('NIK harus terdiri dari 16 angka.')
  const phone = text(customer.phone, 'Nomor telepon', { required: true, max: 40 })
  const address = text(customer.address || '', 'Alamat', { max: 500 })
  const emergency = text(customer.emergency_contact || '', 'Kontak darurat', { max: 120 })
  return transaction(() => {
    if (all('SELECT identity_number FROM customers').some((item) => item.identity_number.replace(/\D/g, '') === identity)) {
      throw new Error('NIK sudah terdaftar. Cari dan pilih pelanggan yang sudah ada.')
    }
    run(
      `INSERT INTO customers (full_name,identity_number,phone,address,emergency_contact,status,created_at)
       VALUES (?,?,?,?,?,'active',?)`,
      [fullName, identity, phone, address, emergency, new Date().toISOString()],
    )
    const customerId = insertId()
    logActivity(session, 'Menambahkan pelanggan melalui transaksi sewa', 'customer', customerId)
    return one('SELECT id, full_name, identity_number, phone, status FROM customers WHERE id = ?', [customerId])
  })
}

async function archiveCustomer(event, { token, id }) {
  const session = requireSession(event, token, ['admin'])
  const customerId = integer(id, 'ID pelanggan', { min: 1 })
  await transaction(() => {
    if (!one('SELECT id FROM customers WHERE id = ? AND status != ?', [customerId, 'archived'])) throw new Error('Pelanggan tidak ditemukan.')
    if (one("SELECT id FROM rentals WHERE customer_id = ? AND status = 'active'", [customerId])) throw new Error('Pelanggan dengan sewa aktif tidak dapat diarsipkan.')
    if (one("SELECT id FROM reservations WHERE customer_id = ? AND status = 'confirmed'", [customerId])) throw new Error('Batalkan reservasi aktif pelanggan ini terlebih dahulu.')
    run("UPDATE customers SET status = 'archived' WHERE id = ?", [customerId])
    logActivity(session, 'Mengarsipkan pelanggan', 'customer', customerId)
  })
}

async function createRental(event, { token, rental }) {
  const session = requireSession(event, token)
  const customerId = integer(rental.customer_id, 'Pelanggan', { min: 1 })
  const deviceId = integer(rental.device_id, 'Unit iPhone', { min: 1 })
  const packageKey = text(rental.rental_package, 'Paket sewa', { required: true, max: 32 })
  const rentalPackage = rentalDomain.rentalPackages[packageKey]
  const isMultiDay = packageKey === 'multi_day'
  if (!rentalPackage && !isMultiDay) throw new Error('Pilih paket sewa atau durasi beberapa hari yang valid.')
  const rentalType = isMultiDay ? 'standard' : rentalPackage.rentalType
  const scheduleMode = 'time'
  const startAt = validDateTime(rental.start_at, 'Waktu mulai')
  const dueAt = validDateTime(rental.due_at, 'Waktu jatuh tempo')
  if (!rentalDomain.canUseRentalStartTime(startAt, currentDateTimeKey(), session.role)) {
    throw new Error('Hanya admin yang dapat mencatat waktu mulai sewa sebelum waktu sekarang.')
  }
  const start = validDate(startAt.slice(0, 10), 'Tanggal mulai')
  const due = validDate(dueAt.slice(0, 10), 'Tanggal jatuh tempo')
  const durationMinutes = rentalDomain.calculateRentalMinutes(startAt, dueAt)
  const days = Math.max(1, Math.ceil(durationMinutes / 1440))
  if (isMultiDay && (durationMinutes < 2880 || durationMinutes % 1440 !== 0 || days > 3650)) {
    throw new Error('Sewa beberapa hari harus berdurasi 2 sampai 3.650 hari penuh.')
  }
  if (!isMultiDay && durationMinutes !== rentalPackage.durationMinutes) {
    throw new Error('Durasi jadwal harus sesuai dengan paket sewa.')
  }
  const ratePeriod = 'day'
  const billingIntervalMinutes = !isMultiDay && packageKey === 'six_hour' ? 360 : 0
  const method = validateMethod(rental.payment_method)
  const paymentMode = text(rental.initial_payment_mode, 'Status pembayaran awal', { required: true, max: 16 })
  const reservationId = rental.reservation_id ? integer(rental.reservation_id, 'ID reservasi', { min: 1 }) : null
  const notes = text(rental.agreement_notes || '', 'Catatan perjanjian', { max: 1500 })
  const customer = one("SELECT * FROM customers WHERE id = ? AND status = 'active'", [customerId])
  if (!customer) throw new Error('Pelanggan tidak ditemukan atau berstatus diblokir.')
  const device = one('SELECT * FROM devices WHERE id = ? AND archived = 0', [deviceId])
  if (!device) throw new Error('Unit iPhone tidak ditemukan.')
  const reservation = reservationId ? one("SELECT * FROM reservations WHERE id = ? AND status = 'confirmed'", [reservationId]) : null
  const fitsReservation = reservation
    && rentalDomain.scheduleContains(
      reservation.start_at, reservation.end_at, reservation.schedule_mode,
      startAt, dueAt, scheduleMode,
    )
  if (reservationId && (!reservation || reservation.customer_id !== customerId || reservation.device_id !== deviceId || !fitsReservation)) {
    throw new Error('Reservasi tidak aktif atau tidak sesuai dengan pelanggan, unit, dan tanggal sewa.')
  }
  const rate = device[isMultiDay ? 'rate_day' : rentalPackage.rateField]
  if (rate <= 0) throw new Error(`Atur tarif paket ${isMultiDay ? 'harian' : rentalPackage.label} unit terlebih dahulu sebelum membuat sewa.`)
  const subtotal = isMultiDay
    ? rentalDomain.calculateRentalPrice(days, 'day', rate)
    : rentalDomain.calculateFixedPackagePrice(durationMinutes, rentalPackage.durationMinutes, rate)
  const discountAmount = integer(rental.discount_amount ?? 0, 'Potongan harga', { max: subtotal })
  const total = rentalDomain.calculateDiscountedRentalPrice(subtotal, discountAmount)
  const partialAmount = paymentMode === 'partial'
    ? integer(rental.initial_payment_amount, 'Pembayaran awal', { min: 1, max: Math.max(0, total - 1) })
    : 0
  let initialPayment
  try {
    initialPayment = rentalDomain.calculateInitialPayment(total, paymentMode, partialAmount)
  } catch {
    if (total < 1) throw new Error('Total sewa harus lebih besar dari nol agar pembayaran awal dapat dicatat.')
    throw new Error('Pilih pembayaran awal lunas atau jumlah sebagian yang lebih kecil dari total sewa.')
  }
  const code = `SWA-${new Date().toISOString().replace(/\D/g, '').slice(0, 12)}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
  await transaction(() => {
    if (!availableForPeriod(deviceId, startAt, dueAt, scheduleMode, reservationId)) {
      throw new Error('Unit sudah disewa/dipesan pada rentang tanggal tersebut atau sedang tidak tersedia.')
    }
    run(
      `INSERT INTO rentals (code,customer_id,reservation_id,start_date,due_date,start_at,due_at,rental_type,schedule_mode,duration_days,duration_minutes,billing_interval_minutes,rental_package,rate_period,rate_amount,subtotal,discount_amount,rent_total,deposit_amount,deposit_paid,down_payment,balance,payment_method,agreement_notes,status,created_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)`,
      [code, customerId, reservationId, start, due, startAt, dueAt, rentalType, scheduleMode, days, durationMinutes, billingIntervalMinutes, packageKey, ratePeriod, rate, subtotal, discountAmount, total, 0, 0, initialPayment, total - initialPayment, method, notes, session.userId, new Date().toISOString()],
    )
    const rentalId = insertId()
    run(
      'INSERT INTO rental_items (rental_id,device_id,model_snapshot,imei_snapshot,capacity_snapshot,color_snapshot,daily_rate_snapshot,hourly_rate_snapshot,six_hour_rate_snapshot,twelve_hour_rate_snapshot,accessories_snapshot) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [rentalId, deviceId, device.model, device.imei, device.capacity_gb, device.color, device.rate_day, device.rate_hour, device.rate_six_hour, device.rate_twelve_hour, device.accessories],
    )
    run('INSERT INTO payments (rental_id,amount,kind,method,paid_at,created_by) VALUES (?,?,?,?,?,?)', [rentalId, initialPayment, 'rent', method, new Date().toISOString(), session.userId])
    if (reservationId) run("UPDATE reservations SET status = 'fulfilled' WHERE id = ?", [reservationId])
    logActivity(session, 'Membuat transaksi sewa', 'rental', rentalId, code)
  })
  return code
}

async function updateRental(event, { token, rental_id, rental }) {
  const session = requireSession(event, token, ['admin'])
  const rentalId = integer(rental_id, 'ID transaksi', { min: 1 })
  const customerId = integer(rental.customer_id, 'Pelanggan', { min: 1 })
  const deviceId = integer(rental.device_id, 'Unit iPhone', { min: 1 })
  const method = validateMethod(rental.payment_method)
  const notes = text(rental.agreement_notes || '', 'Catatan perjanjian', { max: 1500 })
  const discountAmount = integer(rental.discount_amount, 'Potongan harga')

  await transaction(() => {
    const existing = one("SELECT * FROM rentals WHERE id = ? AND status = 'active'", [rentalId])
    if (!existing) throw new Error('Hanya transaksi sewa yang masih berjalan dapat diedit.')
    const extensions = all('SELECT added_minutes, amount FROM rental_extensions WHERE rental_id = ?', [rentalId])
    const extensionMinutes = extensions.reduce((sum, item) => sum + item.added_minutes, 0)
    const extensionAmount = extensions.reduce((sum, item) => sum + item.amount, 0)
    const scheduleMode = existing.schedule_mode
    let startAt
    let dueAt
    let startDate
    let dueDate
    let durationDays
    let durationMinutes
    let ratePeriod
    let packageKey = null
    let rentalType = existing.rental_type
    let billingIntervalMinutes = 0
    let baseDurationMinutes = 0
    if (scheduleMode === 'time') {
      packageKey = text(rental.rental_package, 'Paket sewa', { required: true, max: 32 })
      const rentalPackage = rentalDomain.rentalPackages[packageKey]
      startAt = validDateTime(rental.start_at, 'Waktu mulai')
      dueAt = validDateTime(rental.due_at, 'Waktu jatuh tempo')
      durationMinutes = rentalDomain.calculateRentalMinutes(startAt, dueAt)
      baseDurationMinutes = durationMinutes - extensionMinutes
      if (packageKey === 'multi_day') {
        if (baseDurationMinutes < 2880 || baseDurationMinutes % 1440 !== 0 || baseDurationMinutes / 1440 > 3650) {
          throw new Error('Durasi sewa beberapa hari harus berupa 2 sampai 3.650 hari penuh, di luar perpanjangan.')
        }
        rentalType = 'standard'
      } else {
        if (!rentalPackage || baseDurationMinutes !== rentalPackage.durationMinutes) {
          throw new Error('Durasi jadwal harus sesuai dengan paket sewa dan perpanjangan yang tercatat.')
        }
        rentalType = rentalPackage.rentalType
        billingIntervalMinutes = packageKey === 'six_hour' ? 360 : 0
      }
      startDate = startAt.slice(0, 10)
      dueDate = dueAt.slice(0, 10)
      durationDays = Math.max(1, Math.ceil(durationMinutes / 1440))
      ratePeriod = 'day'
    } else if (scheduleMode === 'all_day') {
      startDate = validDate(rental.start_date, 'Tanggal mulai')
      dueDate = validDate(rental.due_date, 'Tanggal jatuh tempo')
      durationDays = rentalDomain.calculateRentalDays(startDate, dueDate)
      startAt = `${startDate}T00:00`
      dueAt = `${dueDate}T23:59`
      durationMinutes = 0
      ratePeriod = rental.rate_period
      if (!['day', 'week', 'month'].includes(ratePeriod)) throw new Error('Periode tarif transaksi tidak valid.')
      rentalType = 'standard'
    } else {
      throw new Error('Jadwal transaksi tidak valid.')
    }
    const customer = one("SELECT id FROM customers WHERE id = ? AND status != 'archived'", [customerId])
    if (!customer) throw new Error('Pelanggan tidak ditemukan.')
    const device = one('SELECT * FROM devices WHERE id = ? AND archived = 0', [deviceId])
    if (!device) throw new Error('Unit iPhone tidak ditemukan.')
    if (!availableForPeriod(deviceId, startAt, dueAt, scheduleMode, null, rentalId)) {
      throw new Error('Unit sudah disewa/dipesan pada jadwal tersebut atau sedang tidak tersedia.')
    }

    const rateField = scheduleMode === 'time'
      ? packageKey === 'multi_day' ? 'rate_day' : rentalDomain.rentalPackages[packageKey].rateField
      : `rate_${ratePeriod}`
    const rate = device[rateField]
    if (rate <= 0) throw new Error('Atur tarif paket unit terlebih dahulu.')
    const baseSubtotal = scheduleMode === 'time'
      ? packageKey === 'multi_day'
        ? rentalDomain.calculateRentalPrice(baseDurationMinutes / 1440, 'day', rate)
        : rentalDomain.calculateFixedPackagePrice(baseDurationMinutes, rentalDomain.rentalPackages[packageKey].durationMinutes, rate)
      : rentalDomain.calculateRentalPrice(durationDays, ratePeriod, rate)
    const subtotal = baseSubtotal + extensionAmount
    const total = rentalDomain.calculateDiscountedRentalPrice(subtotal, discountAmount)
    const paidRent = one("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = 'rent'", [rentalId]).total
    if (total < paidRent) throw new Error('Total sewa tidak boleh lebih kecil dari pembayaran sewa yang sudah tercatat.')

    run(
      `UPDATE rentals SET customer_id=?, start_date=?, due_date=?, start_at=?, due_at=?,
       rental_type=?, schedule_mode=?, duration_days=?, duration_minutes=?,
       billing_interval_minutes=?, rental_package=?, rate_period=?, rate_amount=?,
       subtotal=?, discount_amount=?, rent_total=?, balance=?,
       payment_method=?, agreement_notes=? WHERE id=?`,
      [
        customerId, startDate, dueDate, startAt, dueAt, rentalType, scheduleMode,
        durationDays, durationMinutes, billingIntervalMinutes,
        packageKey, ratePeriod, rate, subtotal, discountAmount, total,
        total - paidRent, method, notes, rentalId,
      ],
    )
    run(
      `UPDATE rental_items SET device_id=?, model_snapshot=?, imei_snapshot=?, capacity_snapshot=?,
       color_snapshot=?, daily_rate_snapshot=?, hourly_rate_snapshot=?, six_hour_rate_snapshot=?,
       twelve_hour_rate_snapshot=?, accessories_snapshot=? WHERE rental_id=?`,
      [
        deviceId, device.model, device.imei, device.capacity_gb, device.color, device.rate_day,
        device.rate_hour, device.rate_six_hour, device.rate_twelve_hour, device.accessories, rentalId,
      ],
    )
    logActivity(session, 'Mengubah transaksi sewa', 'rental', rentalId, existing.code)
  })
  return true
}

async function extendRental(event, { token, rental_id, extension_period, days, payment_mode, initial_payment_amount, method }) {
  const session = requireSession(event, token)
  const rentalId = integer(rental_id, 'ID transaksi', { min: 1 })
  const period = extension_period
  if (!['six_hour', 'twelve_hour', 'day'].includes(period)) throw new Error('Pilih durasi perpanjangan yang valid.')
  const units = period === 'day' ? integer(days, 'Jumlah hari tambahan', { min: 1, max: 3650 }) : 1
  const paymentMode = text(payment_mode, 'Status pembayaran perpanjangan', { required: true, max: 16 })
  const paymentMethod = validateMethod(method)
  await transaction(() => {
    const rental = one("SELECT * FROM rentals WHERE id = ? AND status = 'active'", [rentalId])
    if (!rental) throw new Error('Hanya transaksi sewa yang masih berjalan dapat diperpanjang.')
    if (rental.schedule_mode !== 'time') throw new Error('Perpanjangan hanya tersedia untuk transaksi dengan jadwal waktu.')
    const now = currentDateTimeKey()
    if (rental.start_at > now) throw new Error('Perpanjangan hanya dapat dilakukan setelah masa sewa dimulai.')
    if (rental.due_at <= now) throw new Error('Masa sewa yang sudah jatuh tempo tidak dapat diperpanjang.')
    const item = one('SELECT * FROM rental_items WHERE rental_id = ?', [rentalId])
    if (!item) throw new Error('Data unit pada transaksi tidak ditemukan.')
    const extension = rentalDomain.calculateRentalExtension(period, units, {
      rateSixHour: item.six_hour_rate_snapshot,
      rateTwelveHour: item.twelve_hour_rate_snapshot,
      rateDay: item.daily_rate_snapshot,
    })
    const newDueDate = new Date(`${rental.due_at}:00.000Z`)
    newDueDate.setUTCMinutes(newDueDate.getUTCMinutes() + extension.addedMinutes)
    if (!Number.isFinite(newDueDate.getTime())) throw new Error('Jadwal perpanjangan tidak valid.')
    const newDueAt = `${newDueDate.toISOString().slice(0, 10)}T${newDueDate.toISOString().slice(11, 16)}`
    if (!availableForPeriod(item.device_id, rental.start_at, newDueAt, 'time', null, rentalId)) {
      throw new Error('Perpanjangan akan berbenturan dengan transaksi atau reservasi lain.')
    }
    const partialAmount = paymentMode === 'partial'
      ? integer(initial_payment_amount, 'Pembayaran perpanjangan', { min: 1, max: Math.max(0, extension.amount - 1) })
      : 0
    let paidAmount
    if (paymentMode === 'unpaid') {
      paidAmount = 0
    } else {
      try {
        paidAmount = rentalDomain.calculateInitialPayment(extension.amount, paymentMode, partialAmount)
      } catch {
        throw new Error('Pilih pembayaran perpanjangan atau masukkan jumlah sebagian yang lebih kecil dari biayanya.')
      }
    }
    const subtotal = rental.subtotal + extension.amount
    const rentTotal = rental.rent_total + extension.amount
    const durationMinutes = rental.duration_minutes + extension.addedMinutes
    const durationDays = Math.max(1, Math.ceil(durationMinutes / 1440))
    if (!Number.isSafeInteger(durationMinutes) || durationDays > 3650) {
      throw new Error('Total masa sewa setelah perpanjangan tidak boleh melebihi 3.650 hari.')
    }
    run(
      `UPDATE rentals SET due_date=?, due_at=?, duration_days=?, duration_minutes=?,
       subtotal=?, rent_total=?, balance=? WHERE id=?`,
      [
        newDueAt.slice(0, 10), newDueAt, durationDays, durationMinutes,
        subtotal, rentTotal, rental.balance + extension.amount - paidAmount, rentalId,
      ],
    )
    run(
      `INSERT INTO rental_extensions (rental_id,extension_period,added_minutes,amount,paid_amount,previous_due_at,new_due_at,created_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [rentalId, period, extension.addedMinutes, extension.amount, paidAmount, rental.due_at, newDueAt, session.userId, new Date().toISOString()],
    )
    if (paidAmount > 0) {
      run('INSERT INTO payments (rental_id,amount,kind,method,paid_at,created_by) VALUES (?,?,?,?,?,?)', [
        rentalId, paidAmount, 'rent', paymentMethod, new Date().toISOString(), session.userId,
      ])
    }
    logActivity(session, 'Memperpanjang transaksi sewa', 'rental', rentalId, `${extension.addedMinutes} menit · ${extension.amount}`)
  })
  return true
}

async function addPayment(event, { token, rental_id, amount, kind, method }) {
  const session = requireSession(event, token)
  const rentalId = integer(rental_id, 'ID transaksi', { min: 1 })
  const paymentAmount = integer(amount, 'Jumlah pembayaran', { min: 1 })
  const paymentKind = kind
  const paymentMethod = validateMethod(method)
  if (!['rent', 'late_fee', 'damage_fee'].includes(paymentKind)) throw new Error('Jenis pembayaran tidak valid.')
  await transaction(() => {
    const rental = activeRental(rentalId)
    if (paymentKind === 'rent' && paymentAmount > rental.balance) throw new Error('Jumlah pembayaran melebihi sisa biaya sewa.')
    if (paymentKind === 'late_fee' || paymentKind === 'damage_fee') {
      if (rental.status !== 'returned') throw new Error('Denda dan biaya kerusakan hanya dapat dibayar setelah pengembalian.')
      const returnRecord = one('SELECT * FROM returns WHERE rental_id = ?', [rentalId])
      if (!returnRecord) throw new Error('Data pengembalian tidak ditemukan.')
      const allocatedToLate = Math.min(returnRecord.late_fee, returnRecord.deposit_deduction)
      const allocatedToDamage = Math.max(0, returnRecord.deposit_deduction - allocatedToLate)
      const paid = one('SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = ?', [rentalId, paymentKind]).total
      const allowed = paymentKind === 'late_fee'
        ? Math.max(0, returnRecord.late_fee - allocatedToLate - paid)
        : Math.max(0, returnRecord.damage_fee - allocatedToDamage - paid)
      if (paymentAmount > allowed) throw new Error('Jumlah pembayaran melebihi sisa tagihan biaya pengembalian.')
      run('UPDATE returns SET outstanding_fee = outstanding_fee - ? WHERE rental_id = ?', [paymentAmount, rentalId])
    }
    run('INSERT INTO payments (rental_id,amount,kind,method,paid_at,created_by) VALUES (?,?,?,?,?,?)', [rentalId, paymentAmount, paymentKind, paymentMethod, new Date().toISOString(), session.userId])
    if (paymentKind === 'rent') {
      run('UPDATE rentals SET balance = balance - ? WHERE id = ?', [paymentAmount, rentalId])
    }
    logActivity(session, 'Mencatat pembayaran', 'rental', rentalId, `${paymentKind}: ${paymentAmount}`)
  })
}

async function processReturn(event, { token, rental_id, returned_at, condition, imei_checked, accessories_checked, photo_name, photo_label, damage_fee, device_status, notes, payment_method, extra_paid }) {
  const session = requireSession(event, token)
  const rentalId = integer(rental_id, 'ID transaksi', { min: 1 })
  if (!['good', 'minor_damage', 'damaged', 'lost'].includes(condition)) throw new Error('Pilih kondisi pengembalian yang valid.')
  if (typeof imei_checked !== 'boolean' || typeof accessories_checked !== 'boolean') throw new Error('Pemeriksaan IMEI dan aksesori wajib dikonfirmasi.')
  const damage = integer(damage_fee, 'Biaya kerusakan')
  const method = validateMethod(payment_method)
  const photo = text(photo_name || '', 'Foto pengembalian', { max: 80 })
  await validateAttachment(photo, 'Foto pengembalian')
  const photoLabel = text(photo_label || '', 'Nama foto pengembalian', { max: 180 })
  const returnNotes = text(notes || '', 'Catatan pengembalian', { max: 1500 })
  if (!deviceStatuses.has(device_status)) throw new Error('Status akhir unit tidak valid.')
  await transaction(() => {
    const rental = one('SELECT * FROM rentals WHERE id = ? AND status = ?', [rentalId, 'active'])
    if (!rental) throw new Error('Sewa ini sudah dikembalikan atau tidak ditemukan.')
    const returnedAt = rental.schedule_mode === 'time'
      ? validDateTime(returned_at, 'Waktu pengembalian')
      : `${validDate(returned_at, 'Tanggal pengembalian')}T23:59`
    if (returnedAt < rental.start_at) throw new Error('Tanggal pengembalian tidak boleh sebelum tanggal mulai sewa.')
    const item = one('SELECT * FROM rental_items WHERE rental_id = ?', [rentalId])
    const lateFee = rental.schedule_mode === 'time'
      ? rentalDomain.calculateProratedLateFee(rentalDomain.minutesLate(rental.due_at, returnedAt), item?.daily_rate_snapshot || 0)
      : rentalDomain.calculateLateFee(rentalDomain.daysLate(rental.due_date, returnedAt.slice(0, 10)), item?.daily_rate_snapshot || 0)
    const settlement = rentalDomain.calculateDepositSettlement(rental.deposit_paid, lateFee, damage)
    let resultingStatus = device_status
    if (condition === 'lost') resultingStatus = 'lost'
    else if (resultingStatus === 'available' && (condition !== 'good' || !imei_checked || !accessories_checked)) resultingStatus = 'maintenance'
    const extraPaid = integer(extra_paid ?? 0, 'Pembayaran biaya tambahan')
    if (extraPaid > settlement.extraDue) throw new Error('Pembayaran tambahan melebihi sisa denda/biaya kerusakan.')
    run(
      `INSERT INTO returns (rental_id,returned_at,condition,imei_checked,accessories_checked,photo_name,photo_label,late_fee,damage_fee,deposit_deduction,deposit_refund,extra_paid,outstanding_fee,device_status,notes,checked_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [rentalId, returnedAt, condition, imei_checked ? 1 : 0, accessories_checked ? 1 : 0, photo || null, photoLabel || null, lateFee, damage, settlement.depositDeduction, settlement.refund, extraPaid, settlement.extraDue - extraPaid, resultingStatus, returnNotes, session.userId],
    )
    const returnId = insertId()
    run("UPDATE rentals SET status = 'returned', actual_return_date = ?, actual_return_at = ? WHERE id = ?", [returnedAt.slice(0, 10), returnedAt, rentalId])
    if (item) run('UPDATE devices SET base_status = ?, condition = ? WHERE id = ?', [resultingStatus, condition === 'lost' ? 'damaged' : condition, item.device_id])
    if (settlement.refund > 0) {
      run('INSERT INTO payments (rental_id,amount,kind,method,paid_at,created_by) VALUES (?,?,?,?,?,?)', [rentalId, settlement.refund, 'deposit_refund', method, new Date().toISOString(), session.userId])
    }
    let remainingPaid = extraPaid
    const latePaid = Math.min(remainingPaid, Math.max(0, lateFee - settlement.depositDeduction))
    if (latePaid > 0) {
      run('INSERT INTO payments (rental_id,amount,kind,method,paid_at,created_by) VALUES (?,?,?,?,?,?)', [rentalId, latePaid, 'late_fee', method, new Date().toISOString(), session.userId])
      remainingPaid -= latePaid
    }
    const damagePaid = Math.min(remainingPaid, Math.max(0, damage - Math.max(0, settlement.depositDeduction - lateFee)))
    if (damagePaid > 0) run('INSERT INTO payments (rental_id,amount,kind,method,paid_at,created_by) VALUES (?,?,?,?,?,?)', [rentalId, damagePaid, 'damage_fee', method, new Date().toISOString(), session.userId])
    logActivity(session, 'Memproses pengembalian', 'return', returnId, rental.code)
  })
  return true
}

async function createReservation(event, { token, reservation }) {
  const session = requireSession(event, token)
  const customerId = integer(reservation.customer_id, 'Pelanggan', { min: 1 })
  const deviceId = integer(reservation.device_id, 'Unit iPhone', { min: 1 })
  const scheduleMode = 'time'
  const startAt = validDateTime(reservation.start_at, 'Waktu mulai reservasi')
  const endAt = validDateTime(reservation.end_at, 'Waktu selesai reservasi')
  const start = validDate(startAt.slice(0, 10), 'Tanggal mulai reservasi')
  const end = validDate(endAt.slice(0, 10), 'Tanggal akhir reservasi')
  const durationMinutes = rentalDomain.calculateRentalMinutes(startAt, endAt)
  if (!Object.values(rentalDomain.rentalPackages).some((item) => item.durationMinutes === durationMinutes)) {
    throw new Error('Reservasi harus menggunakan paket tetap 1, 6, 12, atau 24 jam.')
  }
  if (startAt < currentDateTimeKey()) throw new Error('Waktu mulai reservasi tidak boleh di masa lalu.')
  if (!one("SELECT id FROM customers WHERE id = ? AND status = 'active'", [customerId])) throw new Error('Pelanggan tidak ditemukan atau berstatus diblokir.')
  const notes = text(reservation.notes || '', 'Catatan', { max: 500 })
  const code = `RSV-${new Date().toISOString().replace(/\D/g, '').slice(0, 12)}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
  await transaction(() => {
    if (!availableForPeriod(deviceId, scheduleMode === 'time' ? startAt : start, scheduleMode === 'time' ? endAt : end, scheduleMode)) {
      throw new Error('Unit tidak tersedia pada rentang tanggal reservasi.')
    }
    run(
      `INSERT INTO reservations (code,customer_id,device_id,start_date,end_date,start_at,end_at,schedule_mode,status,notes,created_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,'confirmed',?,?,?)`,
      [code, customerId, deviceId, start, end, startAt, endAt, scheduleMode, notes, session.userId, new Date().toISOString()],
    )
    logActivity(session, 'Membuat reservasi', 'reservation', insertId(), code)
  })
  return code
}

async function cancelReservation(event, { token, id }) {
  const session = requireSession(event, token)
  const reservationId = integer(id, 'ID reservasi', { min: 1 })
  await transaction(() => {
    const reservation = one("SELECT * FROM reservations WHERE id = ? AND status = 'confirmed'", [reservationId])
    if (!reservation) throw new Error('Reservasi tidak ditemukan atau sudah ditutup.')
    run("UPDATE reservations SET status = 'cancelled' WHERE id = ?", [reservationId])
    logActivity(session, 'Membatalkan reservasi', 'reservation', reservationId, reservation.code)
  })
}

async function deleteRental(event, { token, rental_id }) {
  const session = requireSuperAdmin(event, token)
  const rentalId = integer(rental_id, 'ID transaksi', { min: 1 })
  const deleted = await transaction(() => {
    const result = deleteRentalRecords(rentalId, { one, run })
    logActivity(session, 'Menghapus transaksi sewa', 'rental', rentalId, result.code)
    if (result.deletedReservation) {
      logActivity(session, 'Menghapus reservasi terkait', 'reservation', result.deletedReservation.id, result.deletedReservation.code)
    }
    return result
  })
  if (deleted.photoName) {
    if (!attachmentNamePattern.test(deleted.photoName)) {
      throw new Error(`Transaksi ${deleted.code} telah dihapus, tetapi nama foto pengembaliannya tidak valid sehingga file tidak dihapus.`)
    }
    try {
      await fs.unlink(path.join(attachmentDirectory(), deleted.photoName))
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw new Error(`Transaksi ${deleted.code} telah dihapus, tetapi foto pengembaliannya gagal dihapus: ${error.message}`)
      }
    }
  }
}

async function deleteReservation(event, { token, id }) {
  const session = requireSuperAdmin(event, token)
  const reservationId = integer(id, 'ID reservasi', { min: 1 })
  await transaction(() => {
    const reservation = deleteReservationRecord(reservationId, { one, run })
    logActivity(session, 'Menghapus reservasi', 'reservation', reservationId, reservation.code)
  })
}

async function saveMaintenance(event, { token, device_id, description, cost }) {
  const session = requireSession(event, token, ['admin'])
  const deviceId = integer(device_id, 'Unit', { min: 1 })
  const detail = text(description, 'Rincian perawatan', { required: true, max: 1000 })
  const maintenanceCost = integer(cost, 'Biaya perawatan')
  await transaction(() => {
    const device = one('SELECT * FROM devices WHERE id = ? AND archived = 0', [deviceId])
    if (!device) throw new Error('Unit tidak ditemukan.')
    if (device.base_status === 'lost') throw new Error('Unit hilang tidak dapat masuk perawatan.')
    if (one("SELECT id FROM rentals r JOIN rental_items i ON i.rental_id = r.id WHERE i.device_id = ? AND r.status = 'active'", [deviceId])) {
      throw new Error('Unit masih tercatat sedang disewa.')
    }
    if (one("SELECT id FROM maintenance WHERE device_id = ? AND status = 'open'", [deviceId])) {
      throw new Error('Unit sudah memiliki catatan maintenance yang masih berjalan.')
    }
    run(
      `INSERT INTO maintenance (device_id,description,cost,started_at,status,created_by) VALUES (?,?,?,?,'open',?)`,
      [deviceId, detail, maintenanceCost, new Date().toISOString(), session.userId],
    )
    run("UPDATE devices SET base_status = 'maintenance' WHERE id = ?", [deviceId])
    logActivity(session, 'Memulai maintenance', 'device', deviceId, detail)
  })
}

async function completeMaintenance(event, { token, id, final_status }) {
  const session = requireSession(event, token, ['admin'])
  const maintenanceId = integer(id, 'ID maintenance', { min: 1 })
  if (!['available', 'damaged'].includes(final_status)) throw new Error('Status akhir unit tidak valid.')
  await transaction(() => {
    const record = one("SELECT * FROM maintenance WHERE id = ? AND status = 'open'", [maintenanceId])
    if (!record) throw new Error('Catatan maintenance tidak ditemukan atau sudah selesai.')
    run("UPDATE maintenance SET status = 'completed', completed_at = ? WHERE id = ?", [new Date().toISOString(), maintenanceId])
    run('UPDATE devices SET base_status = ? WHERE id = ?', [final_status, record.device_id])
    logActivity(session, 'Menyelesaikan maintenance', 'maintenance', maintenanceId, final_status)
  })
}

async function createUser(event, { token, username, password, role }) {
  const session = requireSession(event, token, ['admin'])
  const normalizedUsername = text(username, 'Username', { required: true, max: 32 })
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(normalizedUsername)) throw new Error('Username harus 3–32 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.')
  validateNewPassword(password)
  if (!['admin', 'cashier', 'super_admin'].includes(role)) throw new Error('Role akun tidak valid.')
  if (role === 'super_admin' && session.role !== 'super_admin') throw new Error('Hanya super admin yang dapat membuat akun super admin.')
  const { salt, hash } = passwordMaterial(password)
  const databaseRole = role === 'super_admin' ? 'admin' : role
  const isSuperAdmin = role === 'super_admin' ? 1 : 0
  await transaction(() => {
    run(
      'INSERT INTO users (username,password_hash,password_salt,role,is_super_admin,created_at) VALUES (?,?,?,?,?,?)',
      [normalizedUsername, hash, salt, databaseRole, isSuperAdmin, new Date().toISOString()],
    )
    logActivity(session, 'Membuat akun pengguna', 'user', insertId(), `${normalizedUsername} (${role})`)
  })
}

async function setUserActive(event, { token, id, active }) {
  const session = requireSession(event, token, ['admin'])
  const userId = integer(id, 'ID pengguna', { min: 1 })
  if (typeof active !== 'boolean') throw new Error('Status akun tidak valid.')
  if (userId === session.userId && !active) throw new Error('Akun yang sedang digunakan tidak dapat dinonaktifkan.')
  await transaction(() => {
    const user = one('SELECT id, username, is_super_admin FROM users WHERE id = ?', [userId])
    if (!user) throw new Error('Pengguna tidak ditemukan.')
    if (user.is_super_admin && session.role !== 'super_admin') {
      throw new Error('Hanya super admin yang dapat mengubah status akun super admin.')
    }
    if (!active && user.is_super_admin && one('SELECT COUNT(*) AS count FROM users WHERE is_super_admin = 1 AND active = 1').count <= 1) {
      throw new Error('Setidaknya satu akun super admin aktif harus dipertahankan.')
    }
    run('UPDATE users SET active = ? WHERE id = ?', [active ? 1 : 0, userId])
    logActivity(session, active ? 'Mengaktifkan akun' : 'Menonaktifkan akun', 'user', userId, user.username)
  })
}

async function chooseAttachment(event, { token, kind }) {
  requireSession(event, token, kind === 'identity' ? ['admin'] : ['admin', 'cashier'])
  if (!['identity', 'return'].includes(kind)) throw new Error('Jenis lampiran tidak valid.')
  const filters = kind === 'identity'
    ? [{ name: 'Dokumen identitas atau foto', extensions: ['jpg', 'jpeg', 'png', 'webp', 'pdf'] }]
    : [{ name: 'Foto kondisi', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: kind === 'identity' ? 'Pilih dokumen identitas' : 'Pilih foto kondisi iPhone',
    properties: ['openFile'],
    filters,
  })
  if (canceled || !filePaths[0]) return null
  const source = filePaths[0]
  const extension = path.extname(source).toLowerCase()
  const allowed = kind === 'identity' ? ['.jpg', '.jpeg', '.png', '.webp', '.pdf'] : ['.jpg', '.jpeg', '.png', '.webp']
  if (!allowed.includes(extension)) throw new Error('Format file tidak didukung.')
  const stat = await fs.stat(source)
  if (stat.size > 10 * 1024 * 1024) throw new Error('Ukuran lampiran maksimal 10 MB.')
  const storedName = `${crypto.randomUUID()}${extension}`
  await fs.mkdir(attachmentDirectory(), { recursive: true })
  await fs.copyFile(source, path.join(attachmentDirectory(), storedName))
  return { storedName, originalName: path.basename(source) }
}

async function openAttachment(event, { token, name }) {
  requireSession(event, token, ['admin'])
  const storedName = text(name, 'Nama lampiran', { required: true, max: 80 })
  if (!attachmentNamePattern.test(storedName)) throw new Error('Lampiran tidak valid.')
  const target = path.join(attachmentDirectory(), storedName)
  const error = await shell.openPath(target)
  if (error) throw new Error(`Lampiran tidak dapat dibuka: ${error}`)
}

async function exportExcel(event, { token, filename, sheets }) {
  requireSession(event, token, ['admin'])
  const safeFilename = text(filename, 'Nama file', { required: true, max: 120 }).replace(/[\\/:*?"<>|]/g, '-')
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Simpan laporan Excel',
    defaultPath: safeFilename.toLowerCase().endsWith('.xlsx') ? safeFilename : `${safeFilename}.xlsx`,
    filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
  })
  if (canceled || !filePath) return false
  const workbook = await createReportWorkbook(sheets)
  const outputPath = filePath.toLowerCase().endsWith('.xlsx') ? filePath : `${filePath}.xlsx`
  await fs.writeFile(outputPath, workbook)
  return true
}

async function exportReportPdf(event, { token, filename }) {
  requireSession(event, token, ['admin'])
  const safeFilename = text(filename, 'Nama file', { required: true, max: 120 }).replace(/[\\/:*?"<>|]/g, '-')
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Simpan laporan PDF',
    defaultPath: safeFilename.toLowerCase().endsWith('.pdf') ? safeFilename : `${safeFilename}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (canceled || !filePath) return false
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Jendela laporan tidak tersedia.')
  const pdf = await mainWindow.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 },
  })
  const outputPath = filePath.toLowerCase().endsWith('.pdf') ? filePath : `${filePath}.pdf`
  await fs.writeFile(outputPath, pdf)
  return true
}

async function backupDatabase(event, { token }) {
  requireSession(event, token, ['admin'])
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Pilih folder tujuan backup Aumi Sewa iPhone',
    properties: ['openDirectory'],
  })
  if (canceled || !filePaths[0]) return false
  const backupDirectory = path.join(filePaths[0], `Aumi-Sewa-iPhone-Backup-${todayKey()}-${crypto.randomBytes(2).toString('hex')}`)
  await fs.mkdir(backupDirectory, { recursive: false })
  await fs.writeFile(path.join(backupDirectory, 'iphone-rental.sqlite'), Buffer.from(database.export()))
  try {
    await fs.cp(attachmentDirectory(), path.join(backupDirectory, 'attachments'), { recursive: true })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return true
}

async function getPrinterConfiguration(event, { token }) {
  requireSession(event, token)
  const printers = await event.sender.getPrintersAsync()
  const bluetoothPorts = await SerialPort.list()
  return {
    printers: printers.map((printer) => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      isDefault: Boolean(printer.isDefault),
    })),
    bluetoothPorts: bluetoothPorts.map((port) => ({
      path: port.path,
      displayName: [port.path, port.friendlyName, port.manufacturer].filter(Boolean).join(' · '),
    })),
    connectionType: one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_connection_type'")?.setting_value || 'windows',
    printerName: one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_printer_name'")?.setting_value || '',
    bluetoothPort: one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_bluetooth_port'")?.setting_value || '',
    bluetoothBaudRate: one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_bluetooth_baud_rate'")?.setting_value || '9600',
    paperWidth: one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_paper_width'")?.setting_value || '58',
  }
}

async function savePrinterConfiguration(event, { token, connection_type, printer_name, bluetooth_port, bluetooth_baud_rate, paper_width }) {
  const session = requireSession(event, token, ['admin'])
  if (!['windows', 'bluetooth'].includes(connection_type)) throw new Error('Pilih koneksi printer yang valid.')
  const paperWidth = integer(Number(paper_width), 'Lebar kertas')
  if (![58, 80].includes(paperWidth)) throw new Error('Pilih lebar kertas thermal 58 atau 80 mm.')
  const bluetoothBaudRate = integer(Number(bluetooth_baud_rate || 9600), 'Kecepatan Bluetooth')
  if (![9600, 19200, 38400, 57600, 115200].includes(bluetoothBaudRate)) {
    throw new Error('Pilih kecepatan port Bluetooth yang didukung.')
  }
  let detail
  if (connection_type === 'windows') {
    const printerName = text(printer_name, 'Nama printer', { required: true, max: 256 })
    const printers = await event.sender.getPrintersAsync()
    if (!printers.some((printer) => printer.name === printerName)) {
      throw new Error('Printer tidak ditemukan oleh Windows. Hubungkan/pasangkan printer melalui pengaturan Windows, lalu muat ulang daftar.')
    }
    detail = printerName
  } else {
    const bluetoothPort = text(bluetooth_port, 'Port Bluetooth', { required: true, max: 16 })
    if (!/^COM\d+$/i.test(bluetoothPort)) throw new Error('Pilih port COM Bluetooth yang valid.')
    const ports = await SerialPort.list()
    if (!ports.some((port) => port.path.toUpperCase() === bluetoothPort.toUpperCase())) {
      throw new Error('Port Bluetooth tidak ditemukan. Pasangkan printer di Windows, buat port COM keluar, lalu muat ulang daftar.')
    }
    detail = bluetoothPort.toUpperCase()
  }
  await transaction(() => {
    run('INSERT OR REPLACE INTO app_settings (setting_key,setting_value) VALUES (?,?)', ['thermal_connection_type', connection_type])
    run('INSERT OR REPLACE INTO app_settings (setting_key,setting_value) VALUES (?,?)', ['thermal_paper_width', String(paperWidth)])
    if (connection_type === 'windows') {
      run('INSERT OR REPLACE INTO app_settings (setting_key,setting_value) VALUES (?,?)', ['thermal_printer_name', detail])
    } else {
      run('INSERT OR REPLACE INTO app_settings (setting_key,setting_value) VALUES (?,?)', ['thermal_bluetooth_port', detail])
      run('INSERT OR REPLACE INTO app_settings (setting_key,setting_value) VALUES (?,?)', ['thermal_bluetooth_baud_rate', String(bluetoothBaudRate)])
    }
    logActivity(session, 'Mengatur printer thermal', 'settings', null, `${connection_type}: ${detail} (${paperWidth} mm)`)
  })
  return true
}

async function printBluetoothReceipt(portName, baudRate, receipt) {
  const port = new SerialPort({ path: portName, baudRate, autoOpen: false })
  await new Promise((resolve, reject) => {
    let settled = false
    const timeout = setTimeout(() => finish(new Error('Printer Bluetooth tidak merespons. Periksa koneksi, lalu coba lagi.')), 15000)
    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (!error) {
        resolve()
      } else if (port.isOpen) {
        port.close(() => reject(error))
      } else {
        reject(error)
      }
    }
    port.on('error', finish)
    port.open((openError) => {
      if (openError) return finish(new Error(`Port Bluetooth gagal dibuka: ${openError.message}`))
      port.write(receipt, (writeError) => {
        if (writeError) return finish(new Error(`Nota gagal dikirim ke printer: ${writeError.message}`))
        port.drain((drainError) => {
          if (drainError) return finish(new Error(`Pengiriman nota terputus: ${drainError.message}`))
          port.close((closeError) => {
            if (closeError) finish(new Error(`Koneksi printer gagal ditutup: ${closeError.message}`))
            else finish()
          })
        })
      })
    })
  })
}

async function printThermalReceipt(event, { token, rental_id }) {
  const session = requireSession(event, token)
  if (!mainWindow || mainWindow.isDestroyed() || event.sender.id !== mainWindow.webContents.id) {
    throw new Error('Jendela nota tidak tersedia untuk dicetak.')
  }
  const rentalId = integer(rental_id, 'ID transaksi', { min: 1 })
  const rental = one(
    `SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone
     FROM rentals r JOIN customers c ON c.id = r.customer_id WHERE r.id = ?`,
    [rentalId],
  )
  if (!rental) throw new Error('Transaksi sewa tidak ditemukan.')
  const connectionType = one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_connection_type'")?.setting_value || 'windows'
  const paperWidth = Number(one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_paper_width'")?.setting_value || '58')
  if (connectionType === 'bluetooth') {
    const bluetoothPort = one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_bluetooth_port'")?.setting_value
    const bluetoothBaudRate = Number(one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_bluetooth_baud_rate'")?.setting_value || '9600')
    if (!bluetoothPort) throw new Error('Pilih port Bluetooth terlebih dahulu di menu Printer Thermal.')
    const ports = await SerialPort.list()
    if (!ports.some((port) => port.path.toUpperCase() === bluetoothPort.toUpperCase())) {
      throw new Error('Port Bluetooth tidak tersedia. Periksa pemasangan printer di Windows, lalu muat ulang daftar port.')
    }
    const device = one(
      `SELECT model_snapshot AS model, imei_snapshot, capacity_snapshot AS capacity_gb,
       color_snapshot AS color, accessories_snapshot FROM rental_items WHERE rental_id = ?`,
      [rentalId],
    )
    const payments = all(
      "SELECT * FROM payments WHERE rental_id = ? AND kind NOT IN ('deposit', 'deposit_refund') ORDER BY paid_at",
      [rentalId],
    )
    const extensions = all('SELECT * FROM rental_extensions WHERE rental_id = ? ORDER BY created_at', [rentalId])
    const returnRecord = one('SELECT * FROM returns WHERE rental_id = ?', [rentalId])
    const receipt = createThermalReceipt({
      rental: {
        ...rental,
        paidRent: one("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE rental_id = ? AND kind = 'rent'", [rentalId]).total,
      },
      customer: { full_name: rental.customer_name, phone: rental.customer_phone },
      device,
      payments,
      extensions,
      returnRecord,
      paperWidth,
    })
    await printBluetoothReceipt(bluetoothPort, bluetoothBaudRate, receipt)
    await transaction(() => logActivity(session, 'Mencetak nota Bluetooth langsung', 'rental', rentalId))
    return true
  }
  if (connectionType !== 'windows') throw new Error('Jenis koneksi printer tersimpan tidak valid. Simpan ulang pengaturan printer.')
  const printerName = one("SELECT setting_value FROM app_settings WHERE setting_key = 'thermal_printer_name'")?.setting_value
  if (!printerName) throw new Error('Pilih printer thermal terlebih dahulu di menu Printer.')
  const printers = await event.sender.getPrintersAsync()
  if (!printers.some((printer) => printer.name === printerName)) {
    throw new Error('Printer yang dipilih tidak terhubung. Periksa koneksi Bluetooth/USB dan daftar printer Windows.')
  }
  await new Promise((resolve, reject) => {
    event.sender.print({
      silent: true,
      deviceName: printerName,
      printBackground: true,
      margins: { marginType: 'none' },
    }, (success, failureReason) => {
      if (success) resolve()
      else reject(new Error(`Nota gagal dicetak oleh Windows: ${failureReason || 'alasan tidak diketahui'}`))
    })
  })
  await transaction(() => logActivity(session, 'Mencetak nota thermal', 'rental', rentalId))
  return true
}

function registerIpc() {
  ipcMain.handle('auth:state', () => ({
    setupRequired: !one('SELECT id FROM users LIMIT 1'),
    recoveryMode: app.isPackaged
      && process.argv.includes(adminRecoveryFlag)
      && !recoveryCompleted
      && Boolean(one("SELECT id FROM users WHERE role = 'admin'")),
  }))
  ipcMain.handle('auth:setup-admin', setupAdmin)
  ipcMain.handle('auth:reset-admin-password', resetAdminPassword)
  ipcMain.handle('auth:login', login)
  ipcMain.handle('auth:logout', async (event, token) => {
    const session = userSessions.get(token)
    if (session?.webContentsId === event.sender.id) {
      await transaction(() => logActivity({ userId: session.userId }, 'Logout', 'session', token))
      userSessions.delete(token)
    }
  })
  ipcMain.handle('app:data', readData)
  ipcMain.handle('device:save', saveDevice)
  ipcMain.handle('device:archive', archiveDevice)
  ipcMain.handle('customer:save', saveCustomer)
  ipcMain.handle('customer:create-for-rental', createRentalCustomer)
  ipcMain.handle('customer:archive', archiveCustomer)
  ipcMain.handle('rental:create', createRental)
  ipcMain.handle('rental:delete', deleteRental)
  ipcMain.handle('rental:update', updateRental)
  ipcMain.handle('rental:extend', extendRental)
  ipcMain.handle('rental:payment', addPayment)
  ipcMain.handle('rental:return', processReturn)
  ipcMain.handle('reservation:create', createReservation)
  ipcMain.handle('reservation:cancel', cancelReservation)
  ipcMain.handle('reservation:delete', deleteReservation)
  ipcMain.handle('maintenance:create', saveMaintenance)
  ipcMain.handle('maintenance:complete', completeMaintenance)
  ipcMain.handle('user:create', createUser)
  ipcMain.handle('user:active', setUserActive)
  ipcMain.handle('file:choose-attachment', chooseAttachment)
  ipcMain.handle('file:open-attachment', openAttachment)
  ipcMain.handle('file:export-excel', exportExcel)
  ipcMain.handle('file:export-report-pdf', exportReportPdf)
  ipcMain.handle('file:backup-database', backupDatabase)
  ipcMain.handle('printer:configuration', getPrinterConfiguration)
  ipcMain.handle('printer:save-configuration', savePrinterConfiguration)
  ipcMain.handle('printer:print-receipt', printThermalReceipt)
  ipcMain.handle('updates:status', () => updateStatus)
  ipcMain.handle('updates:check', async () => {
    if (!app.isPackaged) return updateStatus
    await autoUpdater.checkForUpdates()
    return updateStatus
  })
  ipcMain.handle('updates:install', () => {
    if (!app.isPackaged || updateStatus.state !== 'downloaded') {
      throw new Error('Pembaruan belum siap dipasang.')
    }
    autoUpdater.quitAndInstall()
    return true
  })
}

function publishUpdateStatus(nextStatus) {
  updateStatus = nextStatus
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updates:status', updateStatus)
  }
}

function configureAutoUpdater() {
  if (!app.isPackaged) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => publishUpdateStatus({ state: 'checking' }))
  autoUpdater.on('update-available', (info) => publishUpdateStatus({ state: 'available', version: info.version }))
  autoUpdater.on('update-not-available', (info) => publishUpdateStatus({ state: 'current', version: info.version }))
  autoUpdater.on('download-progress', (progress) => publishUpdateStatus({
    state: 'downloading',
    percent: Math.floor(progress.percent),
  }))
  autoUpdater.on('update-downloaded', (info) => publishUpdateStatus({ state: 'downloaded', version: info.version }))
  autoUpdater.on('error', (error) => {
    console.error('Pembaruan Aumi Sewa iPhone gagal:', error)
    publishUpdateStatus({ state: 'error', message: 'Tidak dapat memeriksa atau mengunduh pembaruan.' })
  })
}

function createWindow() {
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1480, Math.max(760, screenWidth - 40))
  const height = Math.min(940, Math.max(Math.min(620, screenHeight), screenHeight - 40))
  const win = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(1050, width),
    minHeight: Math.min(720, height),
    center: true,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../resources/app-icon.ico'),
    title: 'Aumi Sewa iPhone — Manajemen Penyewaan iPhone',
    backgroundColor: '#0b1020',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mainWindow = win
  const isTrustedRenderer = (webContents) => {
    if (webContents.id !== win.webContents.id) return false
    try {
      const currentUrl = new URL(webContents.getURL())
      if (app.isPackaged) return currentUrl.protocol === 'file:'
      const rendererUrl = new URL(process.env.ELECTRON_RENDERER_URL)
      return currentUrl.origin === rendererUrl.origin
    } catch {
      return false
    }
  }
  win.webContents.session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const videoOnly = details?.mediaTypes?.includes('video') && !details.mediaTypes.includes('audio')
    callback(permission === 'media' && videoOnly && isTrustedRenderer(webContents))
  })
  win.webContents.session.setPermissionCheckHandler((webContents, permission, _origin, details) => {
    const videoOnly = details?.mediaType === 'video'
    return permission === 'media' && videoOnly && isTrustedRenderer(webContents)
  })
  const webContentsId = win.webContents.id
  win.webContents.on('destroyed', () => {
    for (const [token, session] of userSessions) {
      if (session.webContentsId === webContentsId) userSessions.delete(token)
    }
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(path.join(__dirname, '../dist/index.html'))
}

app.whenReady().then(async () => {
  await initializeDatabase()
  registerIpc()
  configureAutoUpdater()
  createWindow()
  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch((error) => {
        console.error('Pemeriksaan pembaruan Aumi Sewa iPhone gagal:', error)
      })
    }, 5000).unref()
  } else {
    publishUpdateStatus({ state: 'unavailable' })
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch((error) => {
  console.error('Gagal menyiapkan database Aumi Sewa iPhone:', error)
  dialog.showErrorBox('Aumi Sewa iPhone tidak dapat dimulai', error.message)
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (database) database.close()
})
