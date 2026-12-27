import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createThermalReceipt } = require('./thermal-receipt.cjs')

test('thermal receipt includes the exact return date and time', () => {
  const receipt = createThermalReceipt({
    rental: {
      code: 'SWA-TEST',
      start_at: '2026-12-27T09:00',
      due_at: '2026-12-27T10:00',
      rental_package: 'one_hour',
      subtotal: 100000,
      discount_amount: 0,
      rent_total: 100000,
      paidRent: 50000,
      balance: 50000,
    },
    customer: { full_name: 'Pelanggan Test', phone: '08123456789' },
    device: { model: 'iPhone 15', capacity_gb: 128, color: 'Hitam', imei_snapshot: '123456789012345' },
    payments: [
      { kind: 'deposit', amount: 200000, method: 'cash', paid_at: '2026-12-27T09:00' },
      { kind: 'deposit_refund', amount: 200000, method: 'cash', paid_at: '2026-12-27T10:42' },
    ],
    extensions: [{ added_minutes: 360, amount: 120000, paid_amount: 50000 }],
    returnRecord: { returned_at: '2026-12-27T10:42', condition: 'good', late_fee: 0, damage_fee: 0, deposit_refund: 200000 },
    paperWidth: 58,
  }).toString('ascii')

  assert.match(receipt, /27-12-2026 10:42/)
  assert.match(receipt, /Telah dibayar: Rp 50\.000/)
  assert.match(receipt, /RIWAYAT PERPANJANGAN/)
  assert.match(receipt, /Tambahan: 6 jam - Rp 120\.000;/)
  assert.match(receipt, /dibayar Rp 50\.000/)
  assert.doesNotMatch(receipt, /Deposit/)
})
