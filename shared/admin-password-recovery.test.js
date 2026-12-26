import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const crypto = require('node:crypto')
const initSqlJs = require('sql.js')
const { resetAdminCredentials } = require('./admin-password-recovery.cjs')

async function createDatabase() {
  const SQL = await initSqlJs({
    locateFile: (file) => join(dirname(require.resolve('sql.js')), file),
  })
  const database = new SQL.Database()
  database.run(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE activity_logs (
      id INTEGER PRIMARY KEY,
      user_id INTEGER,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE customers (id INTEGER PRIMARY KEY, full_name TEXT NOT NULL);
    CREATE TABLE rentals (id INTEGER PRIMARY KEY, code TEXT NOT NULL);
    INSERT INTO users VALUES (1, 'old-admin', 'old-hash', 'old-salt', 'admin', 0);
    INSERT INTO customers VALUES (1, 'Pelanggan tersimpan');
    INSERT INTO rentals VALUES (1, 'SWA-0001');
  `)
  return database
}

test('local recovery changes only the single admin credential and preserves rental records', async () => {
  const database = await createDatabase()
  try {
    const result = resetAdminCredentials(database, {
      username: 'admin-baru',
      password: 'KataSandiBaru123',
    })
    const admin = database.exec('SELECT * FROM users WHERE id = 1')[0].values[0]
    const customers = database.exec('SELECT full_name FROM customers')[0].values
    const rentals = database.exec('SELECT code FROM rentals')[0].values
    const logs = database.exec('SELECT action, details FROM activity_logs')[0].values

    assert.deepEqual(result, { username: 'admin-baru' })
    assert.equal(admin[1], 'admin-baru')
    assert.equal(admin[4], 'admin')
    assert.equal(admin[5], 1)
    assert.equal(crypto.scryptSync('KataSandiBaru123', admin[3], 64).toString('hex'), admin[2])
    assert.deepEqual(customers, [['Pelanggan tersimpan']])
    assert.deepEqual(rentals, [['SWA-0001']])
    assert.deepEqual(logs, [['Reset password admin', 'Pemulihan lokal']])
  } finally {
    database.close()
  }
})

test('local recovery refuses duplicate usernames, invalid passwords, and multiple admins', async () => {
  const database = await createDatabase()
  try {
    database.run("INSERT INTO users VALUES (2, 'kasir', 'hash', 'salt', 'cashier', 1)")
    assert.throws(
      () => resetAdminCredentials(database, { username: 'kasir', password: 'KataSandiBaru123' }),
      /Username tersebut sudah digunakan/,
    )
    assert.throws(
      () => resetAdminCredentials(database, { username: 'admin-baru', password: 'singkat' }),
      /10 sampai 200 karakter/,
    )
    database.run("INSERT INTO users VALUES (3, 'admin-kedua', 'hash', 'salt', 'admin', 1)")
    assert.throws(
      () => resetAdminCredentials(database, { username: 'admin-baru', password: 'KataSandiBaru123' }),
      /beberapa akun admin/i,
    )
  } finally {
    database.close()
  }
})
