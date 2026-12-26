import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const initSqlJs = require('sql.js')
const { migrateProductFeatures } = require('./product-feature-migration.cjs')
const { migrateHourlyRentalSchema } = require('./hourly-schema-migration.cjs')

test('product migration adds packages, discounts, and settings without losing existing rentals', async () => {
  const SQL = await initSqlJs({
    locateFile: (file) => join(dirname(require.resolve('sql.js')), file),
  })
  const database = new SQL.Database()
  try {
    database.run(`
      CREATE TABLE devices (id INTEGER PRIMARY KEY, rate_day INTEGER NOT NULL);
      CREATE TABLE rentals (
        id INTEGER PRIMARY KEY,
        rent_total INTEGER NOT NULL,
        start_date TEXT NOT NULL,
        due_date TEXT NOT NULL,
        actual_return_date TEXT
      );
      CREATE TABLE rental_items (id INTEGER PRIMARY KEY);
      CREATE TABLE reservations (id INTEGER PRIMARY KEY, start_date TEXT NOT NULL, end_date TEXT NOT NULL);
      INSERT INTO devices VALUES (1, 240000);
      INSERT INTO rentals VALUES (1, 240000, '2026-03-01', '2026-03-02', NULL);
      INSERT INTO rental_items VALUES (1);
      INSERT INTO reservations VALUES (1, '2026-04-01', '2026-04-01');
    `)

    migrateHourlyRentalSchema(database)
    migrateProductFeatures(database)
    migrateHourlyRentalSchema(database)
    migrateProductFeatures(database)

    const rental = database.exec('SELECT rent_total,subtotal,discount_amount FROM rentals WHERE id = 1')[0].values[0]
    const rate = database.exec('SELECT rate_day,rate_twelve_hour FROM devices WHERE id = 1')[0].values[0]
    const settingsTable = database.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='app_settings'")
    assert.deepEqual(rental, [240000, 240000, 0])
    assert.deepEqual(rate, [240000, 0])
    assert.equal(settingsTable[0].values[0][0], 'app_settings')
    assert.equal(database.exec('PRAGMA user_version')[0].values[0][0], 4)
  } finally {
    database.close()
  }
})
