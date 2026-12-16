/**
 * Solar Hijri calendar helpers used by the accounting period rules (D-08).
 *
 * The conversion is intentionally arithmetic and dependency-free: it counts
 * solar days from 1 Farvardin 1370 (21 March 1991) using the documented leap
 * rule, so month lengths and year boundaries stay consistent with each other.
 */

const SOLAR_EPOCH_UTC = Date.UTC(1991, 2, 21) // 1 Farvardin 1370
const DAY_MS = 24 * 60 * 60 * 1000
const LEAP_RESIDUES = new Set([1, 5, 9, 13, 17, 22, 26, 30])

const MONTH_LENGTHS = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29]

/** True when `year` is a Solar Hijri leap year (Esfand has 30 days). */
export const isSolarLeapYear = (year: number): boolean => {
  if (!Number.isInteger(year) || year < 1) throw new RangeError('سال باید عدد صحیح باشد')
  return LEAP_RESIDUES.has(((year % 33) + 33) % 33)
}

/** Number of days in a Solar Hijri month (1 = Farvardin, 12 = Esfand). */
export const daysInSolarMonth = (year: number, month: number): number => {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError('ماه باید بین ۱ و ۱۲ باشد')
  }
  if (month === 12 && isSolarLeapYear(year)) return 30
  return MONTH_LENGTHS[month - 1] ?? 29
}

/** Total days in a Solar Hijri year. */
export const daysInSolarYear = (year: number): number =>
  Array.from({ length: 12 }, (_, index) => daysInSolarMonth(year, index + 1)).reduce(
    (total, days) => total + days,
    0,
  )

const daysFromEpoch = (year: number, month: number, day: number): number => {
  let total = 365 * (year - 1370)
  for (let current = 1370; current < year; current += 1) {
    if (isSolarLeapYear(current)) total += 1
  }
  for (let current = 1; current < month; current += 1) {
    total += daysInSolarMonth(year, current)
  }
  return total + (day - 1)
}

const dateFromEpochDays = (days: number): Date => new Date(SOLAR_EPOCH_UTC + days * DAY_MS)

/** UTC date of the first day of a Solar Hijri year. */
export const solarYearStart = (year: number): Date => dateFromEpochDays(daysFromEpoch(year, 1, 1))

/** UTC date of the last day of a Solar Hijri year. */
export const solarYearEnd = (year: number): Date => {
  const nextStart = solarYearStart(year + 1)
  return new Date(nextStart.getTime() - DAY_MS)
}

/** UTC date of the first day of a Solar Hijri month. */
export const solarMonthStart = (year: number, month: number): Date =>
  dateFromEpochDays(daysFromEpoch(year, month, 1))

/** Adds a number of Solar Hijri months to a date, clamping the day. */
export const addSolarMonths = (start: Date, months: number): Date => {
  if (!Number.isInteger(months) || months < 0) throw new RangeError('عدد ماه باید مثبت باشد')
  const parts = solarPartsFromDate(start)
  const totalMonths = parts.year * 12 + (parts.month - 1) + months
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonth = (totalMonths % 12) + 1
  const targetDay = Math.min(parts.day, daysInSolarMonth(targetYear, targetMonth))
  const monthStart = solarMonthStart(targetYear, targetMonth)
  return new Date(monthStart.getTime() + (targetDay - 1) * DAY_MS)
}

/** Formats a UTC date as `YYYY/MM/DD` in Solar Hijri notation. */
export const formatSolarDate = (date: Date): string => {
  const parts = solarPartsFromDate(date)
  const month = String(parts.month).padStart(2, '0')
  const day = String(parts.day).padStart(2, '0')
  return `${parts.year}/${month}/${day}`
}

export type SolarDateParts = { year: number; month: number; day: number }

/** Decomposes a UTC date into Solar Hijri year/month/day. */
export const solarPartsFromDate = (date: Date): SolarDateParts => {
  const target = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  let low = 1370
  let high = 1500
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    if (solarYearStart(mid).getTime() <= target) low = mid + 1
    else high = mid - 1
  }
  const year = high
  let month = 1
  while (month < 12 && solarMonthStart(year, month + 1).getTime() <= target) month += 1
  const day = Math.floor((target - solarMonthStart(year, month).getTime()) / DAY_MS) + 1
  return { year, month, day }
}
