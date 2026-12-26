const ExcelJS = require('exceljs')

async function createReportWorkbook(sheets) {
  if (!Array.isArray(sheets) || sheets.length < 1 || sheets.length > 10) {
    throw new Error('Data laporan Excel tidak valid.')
  }
  if (Buffer.byteLength(JSON.stringify(sheets), 'utf8') > 20 * 1024 * 1024) {
    throw new Error('Data laporan Excel terlalu besar.')
  }

  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'SewaPhone'
  workbook.created = new Date()
  const names = new Set()

  for (const data of sheets) {
    if (!data || typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 31 || /[\\/*?:\[\]]/.test(data.name)) {
      throw new Error('Nama sheet laporan Excel tidak valid.')
    }
    const normalizedName = data.name.toLocaleLowerCase()
    if (names.has(normalizedName)) throw new Error('Nama sheet laporan Excel tidak boleh duplikat.')
    names.add(normalizedName)
    if (!Array.isArray(data.headers) || data.headers.length < 1 || data.headers.length > 50
      || data.headers.some((header) => typeof header !== 'string' || header.length > 100)) {
      throw new Error(`Kolom sheet "${data.name}" tidak valid.`)
    }
    if (!Array.isArray(data.rows) || data.rows.length > 100000) {
      throw new Error(`Baris sheet "${data.name}" tidak valid.`)
    }

    const sheet = workbook.addWorksheet(data.name)
    sheet.columns = data.headers.map((header) => ({ width: Math.min(42, Math.max(12, header.length + 2)) }))
    sheet.addRow(data.headers)
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3656AC' } }
    sheet.getRow(1).alignment = { vertical: 'middle' }
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(data.headers.length).letter}1` }

    for (const row of data.rows) {
      if (!Array.isArray(row) || row.length !== data.headers.length
        || row.some((value) => value !== null && typeof value !== 'string'
          && typeof value !== 'number' && typeof value !== 'boolean'
          || typeof value === 'string' && value.length > 32767
          || typeof value === 'number' && !Number.isFinite(value))) {
        throw new Error(`Isi baris sheet "${data.name}" tidak valid.`)
      }
      sheet.addRow(row)
    }
  }

  return workbook.xlsx.writeBuffer()
}

module.exports = { createReportWorkbook }
