import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const initSqlJs = require('sql.js')
const { migrateHourlyRentalSchema } = require('./hourly-schema-migration.cjs')

test('hourly rental migration preserves legacy date bookings as all-day schedules', async () => {
  const SQL = await initSqlJs({
    locateFile: (file) => join(dirname(require.resolve('sql.js')), file),
  })
  const database = new SQL.Database()
  try {
    database.run(`
      CREATE TABLE devices (id INTEGER PRIMARY KEY, rate_day INTEGER NOT NULL);
      CREATE TABLE rentals (id INTEGER PRIMARY KEY, start_date TEXT NOT NULL, due_date TEXT NOT NULL, actual_return_date TEXT);
      CREATE TABLE rental_items (id INTEGER PRIMARY KEY);
      CREATE TABLE reservations (id INTEGER PRIMARY KEY, start_date TEXT NOT NULL, end_date TEXT NOT NULL);
      INSERT INTO devices (rate_day) VALUES (25000);
      INSERT INTO rentals (start_date,due_date,actual_return_date) VALUES ('2026-03-01','2026-03-02','2026-03-02');
      INSERT INTO reservations (start_date,end_date) VALUES ('2026-03-03','2026-03-04');
      PRAGMA user_version = 1;
    `)

    migrateHourlyRentalSchema(database)
    migrateHourlyRentalSchema(database)

    const rental = database.exec('SELECT rental_type,schedule_mode,start_at,due_at,actual_return_at FROM rentals')[0].values[0]
    const reservation = database.exec('SELECT schedule_mode,start_at,end_at FROM reservations')[0].values[0]
    const rate = database.exec('SELECT rate_hour,rate_six_hour FROM devices')[0].values[0]
    const rentalColumns = new Set(database.exec('PRAGMA table_info(rentals)')[0].values.map((column) => column[1]))
    const itemColumns = new Set(database.exec('PRAGMA table_info(rental_items)')[0].values.map((column) => column[1]))
    assert.deepEqual(rental, ['standard', 'all_day', '2026-03-01T00:00', '2026-03-02T23:59', '2026-03-02T23:59'])
    assert.deepEqual(reservation, ['all_day', '2026-03-03T00:00', '2026-03-04T23:59'])
    assert.deepEqual(rate, [0, 0])
    assert.ok(rentalColumns.has('billing_interval_minutes'))
    assert.ok(itemColumns.has('six_hour_rate_snapshot'))
  } finally {
    database.close()
  }
})
