import assert from 'node:assert/strict'
import test from 'node:test'
import { extractImeiFromBarcode } from './imei-scan.js'

test('barcode scanning accepts a valid plain or labeled IMEI', () => {
  assert.equal(extractImeiFromBarcode('490154203237518'), '490154203237518')
  assert.equal(extractImeiFromBarcode('IMEI: 490154203237518'), '490154203237518')
  assert.equal(extractImeiFromBarcode('IMEI2=490154203237518'), '490154203237518')
})

test('barcode scanning rejects non-IMEI values and invalid check digits', () => {
  assert.equal(extractImeiFromBarcode('0123456789012'), null)
  assert.equal(extractImeiFromBarcode('490154203237519'), null)
  assert.equal(extractImeiFromBarcode('Serial: 490154203237518'), null)
  assert.equal(extractImeiFromBarcode(490154203237518), null)
})
