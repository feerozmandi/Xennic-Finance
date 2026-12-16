/**
 * Prisma boundary mapper for ledger amounts.
 *
 * The database column stores the minor-unit integer `n` itself. The mapper is
 * intentionally string-based: it never multiplies or divides a Decimal and
 * never converts a monetary value through `number`.
 */

import { Prisma } from '../generated/prisma/client.js'
import { MAX_MINOR_UNITS } from './money.js'

export type DecimalLike = { toFixed(): string; toString(): string }

/** Converts a domain minor-unit integer into the value written to Prisma. */
export const minorUnitsToPrismaDecimal = (minorUnits: bigint): Prisma.Decimal => {
  if (minorUnits < 0n) throw new RangeError('مبلغ منفی قابل ذخیره نیست')
  if (minorUnits > MAX_MINOR_UNITS) throw new RangeError('مبلغ از ظرفیت NUMERIC(24,0) بیشتر است')
  return new Prisma.Decimal(minorUnits.toString())
}

/**
 * Converts a Prisma Decimal read from `NUMERIC(24,0)` back into minor units.
 * A fractional part is rejected instead of silently truncated.
 */
export const prismaDecimalToMinorUnits = (value: DecimalLike): bigint => {
  const fixed = value.toFixed()
  if (!/^-?\d+$/.test(fixed)) {
    throw new RangeError(`مقدار پولی غیرمجاز در پایگاه داده: ${fixed}`)
  }
  return BigInt(fixed)
}
