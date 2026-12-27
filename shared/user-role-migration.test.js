import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const initSqlJs = require('sql.js')
const { migrateUserRoles } = require('./user-role-migration.cjs')

test('user role migration promotes existing admins once and preserves cashier roles', async () => {
  const SQL = await initSqlJs({
    locateFile: (file) => join(dirname(require.resolve('sql.js')), file),
  })
  const database = new SQL.Database()
  try {
    database.run(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'cashier'))
      );
      INSERT INTO users (username, role) VALUES ('owner', 'admin'), ('manager', 'admin'), ('cashier', 'cashier');
    `)

    migrateUserRoles(database)
    database.run("INSERT INTO users (username, role) VALUES ('new-admin', 'admin')")
    migrateUserRoles(database)

    const users = database.exec('SELECT username, role, is_super_admin FROM users ORDER BY id')[0].values
    assert.deepEqual(users, [
      ['owner', 'admin', 1],
      ['manager', 'admin', 1],
      ['cashier', 'cashier', 0],
      ['new-admin', 'admin', 0],
    ])
  } finally {
    database.close()
  }
})
