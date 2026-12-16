/**
 * Presentation helpers shared by every screen.
 *
 * Money is converted to tenths of a Toman (bigint) before it reaches a
 * component, so no screen ever performs floating-point arithmetic on a
 * financial amount.
 */

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹']
const LATIN_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

export const toPersianDigits = (value: string): string =>
  value.replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit)

export const toLatinDigits = (value: string): string =>
  value.replace(/[۰-۹]/g, (digit) => LATIN_DIGITS[Number(digit.charCodeAt(0) - 0x06f0)] ?? digit)

const groupThousands = (digits: string): string => {
  const groups: string[] = []
  for (let index = digits.length; index > 0; index -= 3) {
    groups.unshift(digits.slice(Math.max(0, index - 3), index))
  }
  return groups.join('٬')
}

/** Parses a decimal Toman string into tenths of a Toman. */
export const parseToman = (input: string): bigint => {
  const normalized = toLatinDigits(input.trim())
    .replace(/[ \t\n\r]/g, '')
    .replace(/٬/g, '')
    .replace(/,/g, '')
    .replace(/٫/g, '.')
    .replace(/−/g, '-')
  const match = /^-?[0-9]+(\.[0-9]{1})?$/.exec(normalized)
  if (!match) throw new Error('فرمت مبلغ نامعتبر است')
  const negative = normalized.startsWith('-')
  const unsigned = negative ? normalized.slice(1) : normalized
  const parts = unsigned.split('.')
  const whole = parts[0]
  const fraction = parts[1] ?? ''
  if (whole === undefined || whole === '') throw new Error('فرمت مبلغ نامعتبر است')
  const minor = BigInt(whole) * 10n + BigInt(fraction.padEnd(2, '0')) / 10n
  return negative ? -minor : minor
}

/** Formats tenths of a Toman as a Persian decimal string. */
export const formatToman = (minorUnits: bigint | string): string => {
  const value = typeof minorUnits === 'string' ? BigInt(minorUnits) : minorUnits
  const negative = value < 0n
  const absolute = negative ? -value : value
  const whole = absolute / 10n
  const fraction = absolute % 10n
  const body = `${groupThousands(toPersianDigits(whole.toString()))}${
    fraction === 0n ? '' : `٫${toPersianDigits(fraction.toString())}`
  }`
  return negative ? `−${body}` : body
}

/** Formats a Toman amount as Rial (1 Toman = 10 Rial). */
export const formatRial = (minorUnits: bigint | string): string => formatToman(BigInt(minorUnits) * 10n)

/** Formats a plain number with Persian digits and grouping. */
export const formatNumber = (value: number, maximumFractionDigits = 0): string =>
  new Intl.NumberFormat('fa-IR', { maximumFractionDigits }).format(value)

/** Persian-locale date, optionally with a time. */
export const formatDate = (value: Date | string, options: Intl.DateTimeFormatOptions = { dateStyle: 'long' }): string =>
  new Intl.DateTimeFormat('fa-IR', options).format(typeof value === 'string' ? new Date(value) : value)

/** Short Persian date suitable for tables. */
export const formatShortDate = (value: Date | string): string => formatDate(value, { dateStyle: 'short' })
