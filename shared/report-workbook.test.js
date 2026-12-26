import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ExcelJS = require('exceljs')
const { createReportWorkbook } = require('./report-workbook.cjs')

test('report workbook preserves report sheets, numeric values, and formula-like text', async () => {
  const buffer = await createReportWorkbook([{
    name: 'Pembayaran',
    headers: ['Pelanggan', 'Jumlah', 'Catatan'],
    rows: [['=SUM(A1:A2)', 250000, 'DP']],
  }])
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)

  const sheet = workbook.getWorksheet('Pembayaran')
  assert.equal(sheet.getCell('A2').value, '=SUM(A1:A2)')
  assert.equal(sheet.getCell('A2').type, ExcelJS.ValueType.String)
  assert.equal(sheet.getCell('B2').value, 250000)
  assert.equal(sheet.getCell('C2').value, 'DP')
})

test('report workbook rejects malformed columns and row values', async () => {
  await assert.rejects(createReportWorkbook([{ name: 'Laporan', headers: [], rows: [] }]), /Kolom sheet/)
  await assert.rejects(
    createReportWorkbook([{ name: 'Laporan', headers: ['Jumlah'], rows: [[Number.NaN]] }]),
    /Isi baris sheet/,
  )
})
