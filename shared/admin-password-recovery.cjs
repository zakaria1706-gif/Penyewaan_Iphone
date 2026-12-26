const crypto = require('node:crypto')

function passwordMaterial(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return { salt, hash }
}

function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
    throw new Error('Password harus memiliki 10 sampai 200 karakter.')
  }
}

function queryRows(database, query, parameters = []) {
  const statement = database.prepare(query)
  try {
    statement.bind(parameters)
    const rows = []
    while (statement.step()) rows.push(statement.getAsObject())
    return rows
  } finally {
    statement.free()
  }
}

function resetAdminCredentials(database, { username, password }) {
  const normalizedUsername = typeof username === 'string' ? username.trim() : ''
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(normalizedUsername)) {
    throw new Error('Username harus 3–32 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.')
  }
  validateNewPassword(password)

  const admins = queryRows(database, "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 2")
  if (admins.length === 0) throw new Error('Akun admin tidak ditemukan di database lokal.')
  if (admins.length > 1) throw new Error('Ada beberapa akun admin. Minta admin lain melakukan reset dari aplikasi.')

  const adminId = admins[0].id
  if (queryRows(database, 'SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?', [normalizedUsername, adminId]).length) {
    throw new Error('Username tersebut sudah digunakan akun lain.')
  }

  const { salt, hash } = passwordMaterial(password)
  database.run(
    'UPDATE users SET username = ?, password_hash = ?, password_salt = ?, active = 1 WHERE id = ?',
    [normalizedUsername, hash, salt, adminId],
  )
  database.run(
    'INSERT INTO activity_logs (user_id, action, entity, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [adminId, 'Reset password admin', 'user', String(adminId), 'Pemulihan lokal', new Date().toISOString()],
  )
  return { username: normalizedUsername }
}

module.exports = { passwordMaterial, resetAdminCredentials, validateNewPassword }
