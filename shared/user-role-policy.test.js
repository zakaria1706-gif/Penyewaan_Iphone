import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { effectiveRole, hasRole } = require('./user-role-policy.cjs')

test('super admins inherit admin access without being treated as cashiers', () => {
  assert.equal(effectiveRole({ role: 'admin', is_super_admin: 1 }), 'super_admin')
  assert.equal(effectiveRole({ role: 'cashier', is_super_admin: 0 }), 'cashier')
  assert.equal(hasRole('super_admin', ['admin']), true)
  assert.equal(hasRole('super_admin', ['cashier']), false)
  assert.equal(hasRole('cashier', ['admin']), false)
  assert.equal(hasRole('admin', ['super_admin']), false)
})
