/**
 * Strict money helpers for the accounting ledger.
 *
 * Storage is `NUMERIC(24,0)` holding the minor-unit integer `n` directly
 * (1 minor unit = 1 Rial, 1 Toman = 10 minor units). This module deliberately
 * keeps the parsing contract narrower than the legacy Phase 1 helper: the
 * ledger accepts at most one fractional digit and never guesses how to round
 * a value that has more precision than the storage contract allows.
 */

export const TOMAN_MINOR_UNIT = 10n
export const RIAL_PER_TOMAN = 10n

/** Largest minor-unit integer that fits in NUMERIC(24,0). */
export const MAX_MINOR_UNITS = 999_999_999_999_999_999_999_999n

const LATIN_DIGITS = '0123456789'

/** Converts a Persian digit character to its Latin equivalent. */
export const persianDigitToLatin = (digit: string): string | null => {
  const index = '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)
  return index === -1 ? null : LATIN_DIGITS[index]
}

/**
 * Parses an API amount string into minor units.
 *
 * Accepted forms: `12`, `12.5`, `0.5`. Rejected: exponents, grouping
 * separators (`1,234`, `1٬234`), whitespace, more than one fractional digit
 * (`12.50`), leading `+`, and negative or zero values.
 */
export const parseAmountMinorUnits = (input: string): bigint => {
  if (typeof input !== 'string') {
    throw new TypeError('مبلغ باید به‌صورت رشته باشد')
  }
  const value = input
    .trim()
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  if (value.length === 0) throw new RangeError('مبلغ خالی است')
  if (/[eE]/.test(value)) throw new RangeError('نماد علمی برای مبلغ مجاز نیست')
  if (/[,\s\u066b\u066c]/.test(value)) {
    throw new RangeError('جداکنندهٔ هزارگان در مبلغ حسابداری مجاز نیست')
  }
  if (value.startsWith('+')) throw new RangeError('علائم اضافی برای مبلغ مجاز نیست')

  const negative = value.startsWith('-')
  const unsigned = negative ? value.slice(1) : value
  const dotIndex = unsigned.indexOf('.')
  if (dotIndex !== -1 && unsigned.indexOf('.', dotIndex + 1) !== -1) {
    throw new RangeError('مبلغ می‌تواند فقط یک جداگر داشته باشد')
  }

  const wholePart = dotIndex === -1 ? unsigned : unsigned.slice(0, dotIndex)
  const fractionPart = dotIndex === -1 ? '' : unsigned.slice(dotIndex + 1)

  if (wholePart.length === 0 || !/^[0-9]+$/.test(wholePart)) {
    throw new RangeError('بخش صحیح مبلغ نامعتبر است')
  }
  if (dotIndex !== -1 && !/^[0-9]$/.test(fractionPart)) {
    throw new RangeError('مبلغ حسابداری فقط یک رقم اعشاری دارد')
  }

  const whole = BigInt(wholePart)
  const fraction = fractionPart === '' ? 0n : BigInt(fractionPart)
  const minor = whole * TOMAN_MINOR_UNIT + fraction

  if (negative) throw new RangeError('مبلغ منفی در خط دفتر مجاز نیست')
  if (minor === 0n) throw new RangeError('خط دفتر با مبلغ صفر مجاز نیست')
  if (minor > MAX_MINOR_UNITS) {
    throw new RangeError('مبلغ از حد مجاز NUMERIC(24,0) بیشتر است')
  }
  return minor
}

/** Formats minor units as a decimal string with at most one fractional digit. */
export const formatMinorUnitsAsDecimal = (minorUnits: bigint): string => {
  const negative = minorUnits < 0n
  const absolute = negative ? -minorUnits : minorUnits
  const whole = absolute / TOMAN_MINOR_UNIT
  const fraction = absolute % TOMAN_MINOR_UNIT
  const body = fraction === 0n ? whole.toString() : `${whole.toString()}.${fraction.toString()}`
  return negative ? `-${body}` : body
}

/** Formats minor units as a Persian decimal string for display. */
export const formatMinorUnitsAsPersian = (minorUnits: bigint): string => {
  const latin = formatMinorUnitsAsDecimal(minorUnits)
  const [whole, fraction] = latin.split('.')
  const digits = whole.replace(/\d/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  return fraction === undefined ? digits : `${digits}٫${fraction}`
}

/** Returns true when the value fits the storage contract. */
export const isWithinMinorUnitLimit = (value: bigint): boolean =>
  value >= 0n && value <= MAX_MINOR_UNITS

/** Adds two minor-unit amounts and rejects overflow beyond storage capacity. */
export const addMinorUnits = (left: bigint, right: bigint): bigint => {
  const total = left + right
  if (!isWithinMinorUnitLimit(total)) {
    throw new RangeError('مجموع مبلغ‌ها از ظرفیت NUMERIC(24,0) بیشتر است')
  }
  return total
}
