function migrateUserRoles(database) {
  const columns = new Set((database.exec('PRAGMA table_info(users)')[0]?.values || []).map((column) => column[1]))
  if (columns.has('is_super_admin')) return

  database.run('ALTER TABLE users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_super_admin IN (0, 1))')
  database.run("UPDATE users SET is_super_admin = 1 WHERE role = 'admin'")
}

module.exports = { migrateUserRoles }
