function isValidImei(value) {
  if (!/^\d{15}$/.test(value)) return false
  let sum = 0
  for (let index = 0; index < value.length; index += 1) {
    let digit = Number(value[index])
    if (index % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

export function extractImeiFromBarcode(value) {
  if (typeof value !== 'string') return null
  const contents = value.trim()
  const match = contents.match(/(?:^|[\s([{])IMEI(?:\s*[12])?\s*[:=#-]?\s*(\d{15})(?!\d)/i)
  const candidate = match?.[1] || (/^\d{15}$/.test(contents) ? contents : null)
  return candidate && isValidImei(candidate) ? candidate : null
}
