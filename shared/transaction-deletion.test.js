import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const initSqlJs = require('sql.js')
const { deleteRentalRecords, deleteReservationRecord } = require('./transaction-deletion.cjs')

async function createDatabase() {
  const SQL = await initSqlJs({
    locateFile: (file) => join(dirname(require.resolve('sql.js')), file),
  })
  const database = new SQL.Database()
  database.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id INTEGER PRIMARY KEY);
    CREATE TABLE customers (id INTEGER PRIMARY KEY);
    CREATE TABLE devices (id INTEGER PRIMARY KEY);
    CREATE TABLE reservations (id INTEGER PRIMARY KEY, code TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE rentals (id INTEGER PRIMARY KEY, code TEXT NOT NULL, reservation_id INTEGER REFERENCES reservations(id));
    CREATE TABLE rental_items (id INTEGER PRIMARY KEY, rental_id INTEGER NOT NULL REFERENCES rentals(id), device_id INTEGER NOT NULL REFERENCES devices(id));
    CREATE TABLE rental_extensions (id INTEGER PRIMARY KEY, rental_id INTEGER NOT NULL REFERENCES rentals(id));
    CREATE TABLE payments (id INTEGER PRIMARY KEY, rental_id INTEGER NOT NULL REFERENCES rentals(id));
    CREATE TABLE returns (id INTEGER PRIMARY KEY, rental_id INTEGER NOT NULL REFERENCES rentals(id), photo_name TEXT);
    INSERT INTO users VALUES (1);
    INSERT INTO customers VALUES (1);
    INSERT INTO devices VALUES (1);
    INSERT INTO reservations VALUES (1, 'RSV-1', 'fulfilled');
    INSERT INTO rentals VALUES (1, 'SWA-1', 1);
    INSERT INTO rental_items VALUES (1, 1, 1);
    INSERT INTO rental_extensions VALUES (1, 1);
    INSERT INTO payments VALUES (1, 1);
    INSERT INTO returns VALUES (1, 1, 'return-photo.jpg');
  `)
  const query = (sql, params = []) => {
    const statement = database.prepare(sql)
    try {
      statement.bind(params)
      const result = []
      while (statement.step()) result.push(statement.getAsObject())
      return result
    } finally {
      statement.free()
    }
  }
  return {
    database,
    one: (sql, params = []) => query(sql, params)[0] || null,
    run: (sql, params = []) => database.run(sql, params),
    query,
  }
}

test('deleting a rental removes its financial and return records but preserves units and customers', async () => {
  const { database, one, run } = await createDatabase()
  try {
    const deleted = deleteRentalRecords(1, { one, run })
    assert.deepEqual(deleted, {
      code: 'SWA-1',
      photoName: 'return-photo.jpg',
      deletedReservation: { id: 1, code: 'RSV-1' },
    })
    for (const table of ['rentals', 'rental_items', 'rental_extensions', 'payments', 'returns', 'reservations']) {
      assert.equal(one(`SELECT id FROM ${table}`), null, `${table} should be removed`)
    }
    assert.ok(one('SELECT id FROM customers WHERE id = 1'))
    assert.ok(one('SELECT id FROM devices WHERE id = 1'))
    assert.ok(one('SELECT id FROM users WHERE id = 1'))
    assert.deepEqual(database.exec('PRAGMA foreign_key_check'), [])
  } finally {
    database.close()
  }
})

test('deleting a reservation detaches but does not delete its rental', async () => {
  const { database, one, run } = await createDatabase()
  try {
    const deleted = deleteReservationRecord(1, { one, run })
    assert.deepEqual(deleted, { id: 1, code: 'RSV-1' })
    assert.equal(one('SELECT id FROM reservations WHERE id = 1'), null)
    assert.deepEqual(one('SELECT id, reservation_id FROM rentals WHERE id = 1'), { id: 1, reservation_id: null })
    assert.deepEqual(database.exec('PRAGMA foreign_key_check'), [])
  } finally {
    database.close()
  }
})
