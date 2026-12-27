import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateHourlyRentalPrice,
  calculateDepositSettlement,
  calculateDiscountedRentalPrice,
  calculateFixedPackagePrice,
  calculateInitialPayment,
  calculateLateFee,
  calculateProratedLateFee,
  calculateRentalMinutes,
  calculateRentalDays,
  calculateRentalPrice,
  calculateRentalExtension,
  calculateSixHourRentalPrice,
  canUseRentalStartTime,
  daysLate,
  rentalPackages,
  rangesOverlap,
  scheduleContains,
  schedulesOverlap,
} from './rental-domain.js'

test('rental duration uses elapsed calendar days and keeps same-day rentals at one day', () => {
  assert.equal(calculateRentalDays('2026-03-01', '2026-03-01'), 1)
  assert.equal(calculateRentalDays('2026-03-01', '2026-03-04'), 3)
})

test('weekly and monthly pricing round up to each started billing period', () => {
  assert.equal(calculateRentalPrice(8, 'week', 700000), 1400000)
  assert.equal(calculateRentalPrice(31, 'month', 2000000), 4000000)
  assert.equal(calculateRentalPrice(3, 'day', 100000), 300000)
})

test('initial payment is recorded as either the full amount or one valid partial amount', () => {
  assert.equal(calculateInitialPayment(100000, 'full'), 100000)
  assert.equal(calculateInitialPayment(100000, 'partial', 25000), 25000)
  assert.throws(() => calculateInitialPayment(100000, 'partial', 0), RangeError)
  assert.throws(() => calculateInitialPayment(100000, 'partial', 100000), RangeError)
  assert.throws(() => calculateInitialPayment(0, 'full'), RangeError)
})

test('late fees apply only to days after the due date at the daily rate', () => {
  assert.equal(daysLate('2026-03-05', '2026-03-05'), 0)
  assert.equal(daysLate('2026-03-05', '2026-03-08'), 3)
  assert.equal(calculateLateFee(3, 50000), 150000)
})

test('hourly rental pricing prorates exact minutes and rounds up to whole rupiah', () => {
  assert.equal(calculateRentalMinutes('2026-03-01T10:00', '2026-03-01T11:15'), 75)
  assert.equal(calculateHourlyRentalPrice(75, 10000), 12500)
  assert.equal(calculateHourlyRentalPrice(1, 10000), 167)
  assert.throws(() => calculateRentalMinutes('2026-03-01T10:00', '2026-03-01T10:00'), /at least one minute/)
})

test('admins and super admins may use a rental start time earlier than now', () => {
  const now = '2026-03-01T10:00'
  assert.equal(canUseRentalStartTime('2026-03-01T09:00', now, 'admin'), true)
  assert.equal(canUseRentalStartTime('2026-03-01T09:00', now, 'super_admin'), true)
  assert.equal(canUseRentalStartTime('2026-03-01T09:00', now, 'cashier'), false)
  assert.equal(canUseRentalStartTime(now, now, 'cashier'), true)
  assert.equal(canUseRentalStartTime('2026-03-01T11:00', now, 'cashier'), true)
})

test('six-hour rental pricing charges each exact six-hour block', () => {
  assert.equal(calculateSixHourRentalPrice(360, 60000), 60000)
  assert.equal(calculateSixHourRentalPrice(720, 60000), 120000)
  assert.throws(() => calculateSixHourRentalPrice(359, 60000), /multiple of six hours/)
  assert.throws(() => calculateSixHourRentalPrice(420, 60000), /multiple of six hours/)
})

test('rental extensions use the selected fixed package or per-day rate', () => {
  assert.deepEqual(calculateRentalExtension('six_hour', 1, { rateSixHour: 120000 }), {
    addedMinutes: 360, amount: 120000,
  })
  assert.deepEqual(calculateRentalExtension('twelve_hour', 1, { rateTwelveHour: 200000 }), {
    addedMinutes: 720, amount: 200000,
  })
  assert.deepEqual(calculateRentalExtension('day', 3, { rateDay: 250000 }), {
    addedMinutes: 4320, amount: 750000,
  })
  assert.throws(() => calculateRentalExtension('day', 0, { rateDay: 250000 }), RangeError)
  assert.throws(() => calculateRentalExtension('six_hour', 1, { rateSixHour: 0 }), RangeError)
})

test('fixed rental package prices require an exact 1, 6, 12, or 24 hour duration', () => {
  assert.deepEqual(Object.keys(rentalPackages), ['one_hour', 'six_hour', 'twelve_hour', 'twenty_four_hour'])
  assert.equal(calculateFixedPackagePrice(720, rentalPackages.twelve_hour.durationMinutes, 90000), 90000)
  assert.equal(calculateFixedPackagePrice(1440, rentalPackages.twenty_four_hour.durationMinutes, 150000), 150000)
  assert.throws(() => calculateFixedPackagePrice(719, 720, 90000), /match the selected fixed package/)
  assert.throws(() => calculateFixedPackagePrice(720, 600, 90000), /Unsupported fixed rental package/)
})

test('nominal discounts reduce rent subtotal without changing deposit amounts', () => {
  assert.equal(calculateDiscountedRentalPrice(240000, 40000), 200000)
  assert.equal(calculateDiscountedRentalPrice(240000, 240000), 0)
  assert.throws(() => calculateDiscountedRentalPrice(240000, 240001), /no greater than/)
  assert.throws(() => calculateDiscountedRentalPrice(240000, 100.5), /whole amount/)
})

test('hourly rental late fees prorate the daily rate by late minutes', () => {
  assert.equal(calculateProratedLateFee(60, 24000), 1000)
  assert.equal(calculateProratedLateFee(1440, 24000), 24000)
  assert.equal(calculateProratedLateFee(0, 24000), 0)
})

test('deposit covers charges first, refunds any remainder, and leaves excess due', () => {
  assert.deepEqual(calculateDepositSettlement(500000, 150000, 100000), {
    depositDeduction: 250000,
    refund: 250000,
    extraDue: 0,
  })
  assert.deepEqual(calculateDepositSettlement(100000, 150000, 100000), {
    depositDeduction: 100000,
    refund: 0,
    extraDue: 150000,
  })
})

test('availability treats touching reservation dates as a conflict', () => {
  assert.equal(rangesOverlap('2026-03-01', '2026-03-04', '2026-03-04', '2026-03-06'), true)
  assert.equal(rangesOverlap('2026-03-01', '2026-03-04', '2026-03-05', '2026-03-06'), false)
})

test('hourly schedules allow back-to-back bookings and detect real time overlaps', () => {
  assert.equal(schedulesOverlap('2026-03-01T10:00', '2026-03-01T12:00', 'time', '2026-03-01T12:00', '2026-03-01T13:00', 'time'), false)
  assert.equal(schedulesOverlap('2026-03-01T10:00', '2026-03-01T12:00', 'time', '2026-03-01T11:59', '2026-03-01T13:00', 'time'), true)
  assert.equal(schedulesOverlap('2026-03-01T10:00', '2026-03-01T11:00', 'time', '2026-03-01', '2026-03-01', 'all_day'), true)
  assert.equal(schedulesOverlap('2026-03-01T10:00', '2026-03-01T11:00', 'time', '2026-03-02', '2026-03-02', 'all_day'), false)
  assert.equal(scheduleContains('2026-03-01', '2026-03-01', 'all_day', '2026-03-01T10:00', '2026-03-01T11:00', 'time'), true)
})
