function tableColumns(database, table) {
  const result = database.exec(`PRAGMA table_info(${table})`)[0]
  return new Set((result?.values || []).map((column) => column[1]))
}

function addColumn(database, table, column, definition) {
  if (!tableColumns(database, table).has(column)) {
    database.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

function migrateProductFeatures(database) {
  addColumn(database, 'devices', 'rate_twelve_hour', 'INTEGER NOT NULL DEFAULT 0 CHECK (rate_twelve_hour >= 0)')
  addColumn(database, 'rentals', 'rental_package', 'TEXT')
  addColumn(database, 'rentals', 'subtotal', 'INTEGER NOT NULL DEFAULT 0 CHECK (subtotal >= 0)')
  addColumn(database, 'rentals', 'discount_amount', 'INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0)')
  addColumn(database, 'rental_items', 'twelve_hour_rate_snapshot', 'INTEGER NOT NULL DEFAULT 0 CHECK (twelve_hour_rate_snapshot >= 0)')
  database.run('UPDATE rentals SET subtotal = rent_total WHERE subtotal = 0 AND discount_amount = 0')
  database.run(`
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL
    )
  `)
  database.run('PRAGMA user_version = 4')
}

module.exports = { migrateProductFeatures }
