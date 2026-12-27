function ascii(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '?')
}

function localDateTime(value) {
  if (!value) return '—'
  const [date, time = ''] = value.split('T')
  const [year, month, day] = date.split('-')
  return `${day}-${month}-${year}${time ? ` ${time}` : ''}`
}

function wrap(value, width) {
  const words = ascii(value).split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const word of words) {
    if (line && `${line} ${word}`.length > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines
}

function createThermalReceipt({ rental, customer, device, payments, extensions = [], returnRecord, paperWidth }) {
  const width = paperWidth === 80 ? 48 : 32
  const lines = []
  const add = (value = '') => lines.push(...wrap(value, width))
  const pair = (label, value) => {
    const heading = `${label}:`
    const content = ascii(value)
    if (`${heading} ${content}`.length > width && content.length <= width) {
      add(heading)
      add(content)
    } else {
      add(`${heading} ${content}`)
    }
  }
  const divider = '-'.repeat(width)
  const money = (value) => `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(value) || 0)}`
  const packageLabels = {
    one_hour: '1 jam',
    six_hour: '6 jam',
    twelve_hour: '12 jam',
    twenty_four_hour: '24 jam',
    multi_day: 'Beberapa hari',
  }
  const paymentKinds = {
    rent: 'Sewa',
    late_fee: 'Denda',
    damage_fee: 'Kerusakan',
  }
  const paymentMethods = { cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS', card: 'Kartu' }
  const conditions = { good: 'Baik', minor_damage: 'Lecet ringan', damaged: 'Rusak', lost: 'Hilang' }

  lines.push('AUMI SEWA IPHONE'.padStart(Math.floor((width + 16) / 2)))
  lines.push('INVOICE & BUKTI SERAH TERIMA'.padStart(Math.floor((width + 29) / 2)))
  add('')
  add(`Kode: ${rental.code}`)
  add(divider)
  pair('Pelanggan', customer?.full_name || '—')
  pair('Telepon', customer?.phone || '—')
  pair('Unit', `${device?.model || '—'} ${device?.capacity_gb || ''} GB ${device?.color || ''}`)
  pair('IMEI', device?.imei_snapshot || device?.imei || '—')
  pair('Aksesori', device?.accessories_snapshot || '—')
  pair('Mulai', localDateTime(rental.start_at))
  pair('Jatuh tempo', localDateTime(rental.due_at))
  pair('Paket', packageLabels[rental.rental_package] || rental.rental_package || '—')
  add(divider)
  pair('Subtotal sewa', money(rental.subtotal ?? rental.rent_total))
  pair('Potongan', money(rental.discount_amount))
  pair('TOTAL SEWA', money(rental.rent_total))
  pair('Telah dibayar', money(rental.paidRent ?? rental.down_payment))
  pair('Sisa sewa', money(rental.balance))
  const visiblePayments = payments.filter((payment) => !['deposit', 'deposit_refund'].includes(payment.kind))
  if (extensions.length) {
    add(divider)
    add('RIWAYAT PERPANJANGAN')
    for (const extension of extensions) {
      const duration = extension.added_minutes % 1440 === 0
        ? `${extension.added_minutes / 1440} hari`
        : `${extension.added_minutes / 60} jam`
      pair('Tambahan', `${duration} - ${money(extension.amount)}; dibayar ${money(extension.paid_amount)}`)
    }
  }
  if (rental.agreement_notes) {
    add(divider)
    pair('Catatan', rental.agreement_notes)
  }
  if (visiblePayments.length) {
    add(divider)
    add('RIWAYAT PEMBAYARAN')
    for (const payment of visiblePayments) {
      pair(localDateTime(payment.paid_at), `${paymentKinds[payment.kind] || payment.kind} · ${paymentMethods[payment.method] || payment.method} ${money(payment.amount)}`)
    }
  }
  if (returnRecord) {
    add(divider)
    add('PENGEMBALIAN')
    pair('Kembali', localDateTime(returnRecord.returned_at))
    pair('Kondisi', conditions[returnRecord.condition] || returnRecord.condition)
    pair('Denda', money(returnRecord.late_fee))
    pair('Kerusakan', money(returnRecord.damage_fee))
  }
  add('')
  lines.push('Terima kasih'.padStart(Math.floor((width + 12) / 2)))
  return Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x00]),
    Buffer.from(`${lines.join('\n')}\n\n\n`, 'ascii'),
  ])
}

module.exports = { createThermalReceipt }
