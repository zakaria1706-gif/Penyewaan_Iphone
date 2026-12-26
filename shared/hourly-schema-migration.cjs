function tableColumns(database, table) {
  const result = database.exec(`PRAGMA table_info(${table})`)[0]
  return new Set((result?.values || []).map((column) => column[1]))
}

function addColumn(database, table, column, definition) {
  if (!tableColumns(database, table).has(column)) {
    database.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

function migrateHourlyRentalSchema(database) {
  addColumn(database, 'devices', 'rate_hour', 'INTEGER NOT NULL DEFAULT 0 CHECK (rate_hour >= 0)')
  addColumn(database, 'devices', 'rate_six_hour', 'INTEGER NOT NULL DEFAULT 0 CHECK (rate_six_hour >= 0)')
  addColumn(database, 'rentals', 'rental_type', "TEXT NOT NULL DEFAULT 'standard' CHECK (rental_type IN ('standard', 'hourly'))")
  addColumn(database, 'rentals', 'schedule_mode', "TEXT NOT NULL DEFAULT 'all_day' CHECK (schedule_mode IN ('all_day', 'time'))")
  addColumn(database, 'rentals', 'duration_minutes', 'INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0)')
  addColumn(database, 'rentals', 'billing_interval_minutes', 'INTEGER NOT NULL DEFAULT 0 CHECK (billing_interval_minutes IN (0, 360))')
  addColumn(database, 'rentals', 'start_at', 'TEXT')
  addColumn(database, 'rentals', 'due_at', 'TEXT')
  addColumn(database, 'rentals', 'actual_return_at', 'TEXT')
  addColumn(database, 'rental_items', 'hourly_rate_snapshot', 'INTEGER NOT NULL DEFAULT 0 CHECK (hourly_rate_snapshot >= 0)')
  addColumn(database, 'rental_items', 'six_hour_rate_snapshot', 'INTEGER NOT NULL DEFAULT 0 CHECK (six_hour_rate_snapshot >= 0)')
  addColumn(database, 'reservations', 'schedule_mode', "TEXT NOT NULL DEFAULT 'all_day' CHECK (schedule_mode IN ('all_day', 'time'))")
  addColumn(database, 'reservations', 'start_at', 'TEXT')
  addColumn(database, 'reservations', 'end_at', 'TEXT')

  database.run(
    `UPDATE rentals SET
      start_at = COALESCE(start_at, start_date || 'T00:00'),
      due_at = COALESCE(due_at, due_date || 'T23:59'),
      actual_return_at = COALESCE(actual_return_at, CASE WHEN actual_return_date IS NULL THEN NULL ELSE actual_return_date || 'T23:59' END)`,
  )
  database.run(
    `UPDATE reservations SET
      start_at = COALESCE(start_at, start_date || 'T00:00'),
      end_at = COALESCE(end_at, end_date || 'T23:59')`,
  )
  database.run('PRAGMA user_version = 3')
}

module.exports = { migrateHourlyRentalSchema }
