import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const initSqlJs = require('sql.js')
const mainPath = fileURLToPath(new URL('../electron/main.cjs', import.meta.url))
const mainSource = readFileSync(mainPath, 'utf8')
const schemaStart = mainSource.indexOf('const schema = ')
const templateStart = mainSource.indexOf(String.fromCharCode(96), schemaStart)
const templateEnd = mainSource.indexOf(String.fromCharCode(96), templateStart + 1)
const schema = templateStart >= 0 && templateEnd > templateStart ? mainSource.slice(templateStart + 1, templateEnd) : null

test('SQLite schema creates all rental tables and enforces unique device IMEIs', async () => {
  assert.ok(schema, 'Electron main process must define the SQLite schema')
  const SQL = await initSqlJs({
    locateFile: (file) => join(dirname(require.resolve('sql.js')), file),
  })
  const database = new SQL.Database()
  try {
    database.run(schema)
    const deviceColumns = database.exec('PRAGMA table_info(devices)')[0].values.map((column) => column[1])
    const rentalColumns = database.exec('PRAGMA table_info(rentals)')[0].values.map((column) => column[1])
    const reservationColumns = database.exec('PRAGMA table_info(reservations)')[0].values.map((column) => column[1])
    const extensionColumns = database.exec('PRAGMA table_info(rental_extensions)')[0].values.map((column) => column[1])
    const userColumns = database.exec('PRAGMA table_info(users)')[0].values.map((column) => column[1])
    assert.ok(deviceColumns.includes('rate_hour'))
    assert.ok(deviceColumns.includes('rate_six_hour'))
    assert.ok(deviceColumns.includes('rate_twelve_hour'))
    assert.ok(rentalColumns.includes('duration_minutes'))
    assert.ok(rentalColumns.includes('billing_interval_minutes'))
    assert.ok(rentalColumns.includes('discount_amount'))
    assert.ok(rentalColumns.includes('rental_package'))
    assert.ok(rentalColumns.includes('start_at'))
    assert.ok(reservationColumns.includes('schedule_mode'))
    assert.ok(extensionColumns.includes('added_minutes'))
    assert.ok(extensionColumns.includes('paid_amount'))
    assert.ok(userColumns.includes('is_super_admin'))
    const tables = database.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")[0].values.flat()
    assert.deepEqual(tables, ['activity_logs', 'app_settings', 'customers', 'devices', 'maintenance', 'payments', 'rental_extensions', 'rental_items', 'rentals', 'reservations', 'returns', 'users'])
    database.run(
      `INSERT INTO devices (model,capacity_gb,color,imei,condition,battery_health,rate_day,rate_week,rate_month,deposit_amount,created_at)
       VALUES ('iPhone 13',128,'Midnight','123456789012345','good',95,100000,500000,1500000,500000,'2026-01-01T00:00:00.000Z')`,
    )
    assert.throws(() => database.run(
      `INSERT INTO devices (model,capacity_gb,color,imei,condition,battery_health,rate_day,rate_week,rate_month,deposit_amount,created_at)
       VALUES ('iPhone 14',128,'Blue','123456789012345','good',95,100000,500000,1500000,500000,'2026-01-01T00:00:00.000Z')`,
    ))
    assert.deepEqual(database.exec('PRAGMA foreign_key_check'), [])
  } finally {
    database.close()
  }
})
