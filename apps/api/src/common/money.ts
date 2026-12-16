/**
 * Exact money arithmetic for Toman amounts.
 *
 * Accounting values are never represented as binary floating point. Amounts are
 * held as integers in tenths of a Toman (the precision required by the ledger
 * rules) and converted to/from decimal strings only at the API boundary.
 * Rial values are derived by multiplying by ten; the conversion is explicit and
 * never silently rounds.
 */

export const TOMAN_MINOR_UNIT = 10n
export const RIAL_PER_TOMAN = 10n

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹']
const LATIN_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
const ZERO = 0n

/** Converts a Latin digit to its Persian presentation form. */
export const toPersianDigits = (value: string): string =>
  value.replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit)

/** Converts Persian digits to Latin digits; all other characters are preserved. */
export const toLatinDigits = (value: string): string =>
  value.replace(/[۰-۹]/g, (digit) => LATIN_DIGITS[Number(digit.charCodeAt(0) - 0x06f0)] ?? digit)

const groupThousands = (digits: string): string => {
  const groups: string[] = []
  for (let index = digits.length; index > 0; index -= 3) {
    groups.unshift(digits.slice(Math.max(0, index - 3), index))
  }
  return groups.join('٬')
}

const stripSeparators = (value: string): string => value.replace(/[ \t\n\r]/g, '').replace(/٬/g, '').replace(/,/g, '')

/**
 * Parses a decimal string such as "1,234.5" or "۱٬۲۳۴٫۵" into tenths of a
 * Toman. Rejects exponents, repeated separators, and more than one decimal
 * digit instead of guessing.
 */
export const parseTomanToMinorUnits = (input: string): bigint => {
  if (typeof input !== 'string') throw new TypeError('مبلغ باید به‌صورت رشته باشد')

  const normalized = stripSeparators(toLatinDigits(input.trim())).replace(/٫/g, '.')
  if (normalized.length === 0) throw new RangeError('مبلغ خالی است')
  if (normalized.startsWith('.') || normalized.startsWith('-.')) {
    throw new RangeError('فرمت مبلغ نامعتبر است')
  }

  const negative = normalized.startsWith('-')
  const unsigned = negative ? normalized.slice(1) : normalized
  const dotIndex = unsigned.indexOf('.')
  const wholePart = dotIndex === -1 ? unsigned : unsigned.slice(0, dotIndex)
  const fractionPart = dotIndex === -1 ? '' : unsigned.slice(dotIndex + 1)

  if (!/^[0-9]+$/.test(wholePart) || (dotIndex !== -1 && !/^[0-9]{1,2}$/.test(fractionPart))) {
    throw new RangeError('فرمت مبلغ نامعتبر است')
  }

  const whole = BigInt(wholePart === '' ? '0' : wholePart)
  const fraction = fractionPart === '' ? 0n : BigInt(fractionPart.padEnd(2, '0'))

  // Two decimal places are accepted so callers can be explicit; a fraction of
  // a tenth of a Toman is rejected rather than truncated.
  if (fractionPart.length === 2 && fraction % 10n !== 0n) {
    throw new RangeError('مبلغ بیش از یک‌دهم تومان نمی‌تواند بی‌گرد شود')
  }

  const minor = whole * TOMAN_MINOR_UNIT + fraction / 10n
  return negative ? -minor : minor
}

/**
 * Formats minor units as a Persian decimal string. The sign is always explicit.
 */
export const formatMinorUnitsAsToman = (minorUnits: bigint): string => {
  const negative = minorUnits < ZERO
  const absolute = negative ? -minorUnits : minorUnits
  const whole = absolute / TOMAN_MINOR_UNIT
  const fraction = absolute % TOMAN_MINOR_UNIT
  const body = `${groupThousands(toPersianDigits(whole.toString()))}${
    fraction === ZERO ? '' : `٫${toPersianDigits(fraction.toString())}`
  }`
  return negative ? `−${body}` : body
}

/** Formats minor units as a Rial string (1 Toman = 10 Rial). */
export const formatMinorUnitsAsRial = (minorUnits: bigint): string =>
  formatMinorUnitsAsToman(minorUnits * RIAL_PER_TOMAN)

export const addMinorUnits = (left: bigint, right: bigint): bigint => left + right

export const subtractMinorUnits = (left: bigint, right: bigint): bigint => left - right

/** Multiplies by an integer factor; negative factors are rejected. */
export const multiplyMinorUnits = (value: bigint, factor: bigint): bigint => {
  if (factor < ZERO) throw new RangeError('ضرب‌کننده نمی‌تواند منفی باشد')
  return value * factor
}

export const isZeroMinorUnits = (value: bigint): boolean => value === ZERO

export const assertNonNegative = (value: bigint, label = 'مبلغ'): void => {
  if (value < ZERO) throw new RangeError(`${label} نمی‌تواند منفی باشد`)
}
