const DAY_MS = 24 * 60 * 60 * 1000

export const rentalPackages = Object.freeze({
  one_hour: Object.freeze({ durationMinutes: 60, rateField: 'rate_hour', rentalType: 'hourly', label: '1 jam' }),
  six_hour: Object.freeze({ durationMinutes: 360, rateField: 'rate_six_hour', rentalType: 'hourly', label: '6 jam' }),
  twelve_hour: Object.freeze({ durationMinutes: 720, rateField: 'rate_twelve_hour', rentalType: 'hourly', label: '12 jam' }),
  twenty_four_hour: Object.freeze({ durationMinutes: 1440, rateField: 'rate_day', rentalType: 'standard', label: '24 jam' }),
})

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError('Expected an ISO calendar date.')
  }
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError('Expected a valid ISO calendar date.')
  }
  return date.getTime()
}

export function calculateRentalDays(startDate, dueDate) {
  const difference = dateValue(dueDate) - dateValue(startDate)
  if (difference < 0) throw new RangeError('Due date cannot be before start date.')
  return Math.max(1, Math.ceil(difference / DAY_MS))
}

export function calculateRentalPrice(days, period, rate) {
  if (!Number.isSafeInteger(days) || days < 1 || !Number.isSafeInteger(rate) || rate < 0) {
    throw new RangeError('Rental duration and rate must be non-negative safe integers.')
  }
  let total
  if (period === 'day') total = days * rate
  else if (period === 'week') total = Math.ceil(days / 7) * rate
  else if (period === 'month') total = Math.ceil(days / 30) * rate
  else throw new TypeError('Unsupported rental period.')
  if (!Number.isSafeInteger(total)) throw new RangeError('Rental price exceeds the supported amount.')
  return total
}

function dateTimeValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new TypeError('Expected an ISO local date and time.')
  }
  const date = value.slice(0, 10)
  dateValue(date)
  const hour = Number(value.slice(11, 13))
  const minute = Number(value.slice(14, 16))
  if (hour > 23 || minute > 59) throw new TypeError('Expected a valid local time.')
  return dateValue(date) + (hour * 60 + minute) * 60 * 1000
}

export function validateLocalDateTime(value) {
  dateTimeValue(value)
  return value
}

export function canUseRentalStartTime(startAt, now, role) {
  dateTimeValue(startAt)
  dateTimeValue(now)
  return role === 'admin' || role === 'super_admin' || startAt >= now
}

export function calculateRentalMinutes(startAt, dueAt) {
  const minutes = (dateTimeValue(dueAt) - dateTimeValue(startAt)) / (60 * 1000)
  if (minutes < 1) throw new RangeError('Hourly rental must last at least one minute.')
  return minutes
}

export function calculateFixedPackagePrice(minutes, packageMinutes, rate) {
  if (!Number.isSafeInteger(packageMinutes) || !Object.values(rentalPackages).some((item) => item.durationMinutes === packageMinutes)) {
    throw new RangeError('Unsupported fixed rental package.')
  }
  if (!Number.isSafeInteger(minutes) || minutes !== packageMinutes || !Number.isSafeInteger(rate) || rate < 0) {
    throw new RangeError('Rental duration must match the selected fixed package.')
  }
  return rate
}

export function calculateDiscountedRentalPrice(subtotal, discountAmount) {
  if (!Number.isSafeInteger(subtotal) || subtotal < 0
    || !Number.isSafeInteger(discountAmount) || discountAmount < 0 || discountAmount > subtotal) {
    throw new RangeError('Discount must be a non-negative whole amount no greater than the rental subtotal.')
  }
  return subtotal - discountAmount
}

export function calculateInitialPayment(total, mode, amount = 0) {
  if (!Number.isSafeInteger(total) || total < 1) {
    throw new RangeError('Rental total must be a positive safe integer.')
  }
  if (mode === 'full') return total
  if (mode === 'partial' && total > 1 && Number.isSafeInteger(amount) && amount > 0 && amount < total) {
    return amount
  }
  throw new RangeError('A partial initial payment must be positive and less than the rental total.')
}

export function minutesLate(dueAt, returnedAt) {
  return Math.max(0, Math.floor((dateTimeValue(returnedAt) - dateTimeValue(dueAt)) / (60 * 1000)))
}

export function calculateHourlyRentalPrice(minutes, hourlyRate) {
  if (!Number.isSafeInteger(minutes) || minutes < 1 || !Number.isSafeInteger(hourlyRate) || hourlyRate < 0) {
    throw new RangeError('Rental duration and hourly rate must be non-negative safe integers.')
  }
  const total = Math.ceil(minutes * hourlyRate / 60)
  if (!Number.isSafeInteger(total)) throw new RangeError('Rental price exceeds the supported amount.')
  return total
}

export function calculateSixHourRentalPrice(minutes, sixHourRate) {
  if (!Number.isSafeInteger(minutes) || minutes < 360 || minutes % 360 !== 0 || !Number.isSafeInteger(sixHourRate) || sixHourRate < 0) {
    throw new RangeError('Six-hour rental duration must be a positive multiple of six hours.')
  }
  const total = (minutes / 360) * sixHourRate
  if (!Number.isSafeInteger(total)) throw new RangeError('Rental price exceeds the supported amount.')
  return total
}

export function calculateRentalExtension(period, units, rates) {
  if (period === 'six_hour') {
    if (units !== 1 || !Number.isSafeInteger(rates.rateSixHour) || rates.rateSixHour <= 0) {
      throw new RangeError('A positive six-hour rate is required for this extension.')
    }
    return { addedMinutes: 360, amount: rates.rateSixHour }
  }
  if (period === 'twelve_hour') {
    if (units !== 1 || !Number.isSafeInteger(rates.rateTwelveHour) || rates.rateTwelveHour <= 0) {
      throw new RangeError('A positive twelve-hour rate is required for this extension.')
    }
    return { addedMinutes: 720, amount: rates.rateTwelveHour }
  }
  if (period === 'day') {
    if (!Number.isSafeInteger(units) || units < 1 || units > 3650
      || !Number.isSafeInteger(rates.rateDay) || rates.rateDay <= 0) {
      throw new RangeError('A positive daily rate and a valid number of days are required for this extension.')
    }
    return { addedMinutes: units * 1440, amount: calculateRentalPrice(units, 'day', rates.rateDay) }
  }
  throw new TypeError('Unsupported rental extension period.')
}

export function daysLate(dueDate, returnedDate) {
  const difference = dateValue(returnedDate) - dateValue(dueDate)
  return Math.max(0, Math.ceil(difference / DAY_MS))
}

export function calculateLateFee(lateDays, dailyRate) {
  if (!Number.isSafeInteger(lateDays) || lateDays < 0 || !Number.isSafeInteger(dailyRate) || dailyRate < 0) {
    throw new RangeError('Late days and daily rate must be non-negative safe integers.')
  }
  return lateDays * dailyRate
}

export function calculateProratedLateFee(lateMinutes, dailyRate) {
  if (!Number.isSafeInteger(lateMinutes) || lateMinutes < 0 || !Number.isSafeInteger(dailyRate) || dailyRate < 0) {
    throw new RangeError('Late minutes and daily rate must be non-negative safe integers.')
  }
  const fee = Math.ceil(lateMinutes * dailyRate / 1440)
  if (!Number.isSafeInteger(fee)) throw new RangeError('Late fee exceeds the supported amount.')
  return fee
}

function scheduleBounds(start, end, mode) {
  if (mode === 'all_day') {
    const startDate = start.slice(0, 10)
    const endDate = end.slice(0, 10)
    const startTime = dateValue(startDate)
    const endTime = dateValue(endDate) + DAY_MS
    if (endTime <= startTime) throw new RangeError('Schedule end must not be before its start.')
    return [startTime, endTime]
  }
  if (mode === 'time') {
    const startTime = dateTimeValue(start)
    const endTime = dateTimeValue(end)
    if (endTime <= startTime) throw new RangeError('Schedule end must be after its start.')
    return [startTime, endTime]
  }
  throw new TypeError('Unsupported schedule mode.')
}

export function schedulesOverlap(startA, endA, modeA, startB, endB, modeB) {
  const [startTimeA, endTimeA] = scheduleBounds(startA, endA, modeA)
  const [startTimeB, endTimeB] = scheduleBounds(startB, endB, modeB)
  return startTimeA < endTimeB && startTimeB < endTimeA
}

export function scheduleContains(outerStart, outerEnd, outerMode, innerStart, innerEnd, innerMode) {
  const [outerStartTime, outerEndTime] = scheduleBounds(outerStart, outerEnd, outerMode)
  const [innerStartTime, innerEndTime] = scheduleBounds(innerStart, innerEnd, innerMode)
  return outerStartTime <= innerStartTime && innerEndTime <= outerEndTime
}

export function calculateDepositSettlement(depositPaid, lateFee, damageFee) {
  for (const amount of [depositPaid, lateFee, damageFee]) {
    if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError('Amounts must be non-negative safe integers.')
  }
  const totalFees = lateFee + damageFee
  if (!Number.isSafeInteger(totalFees)) throw new RangeError('Fees exceed the supported amount.')
  const depositDeduction = Math.min(depositPaid, totalFees)
  return {
    depositDeduction,
    refund: depositPaid - depositDeduction,
    extraDue: totalFees - depositDeduction,
  }
}

export function rangesOverlap(startA, endA, startB, endB) {
  return dateValue(startA) <= dateValue(endB) && dateValue(startB) <= dateValue(endA)
}
