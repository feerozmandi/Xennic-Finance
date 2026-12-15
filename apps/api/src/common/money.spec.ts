import { describe, expect, it } from 'vitest'
import {
  addMinorUnits,
  formatMinorUnitsAsRial,
  formatMinorUnitsAsToman,
  multiplyMinorUnits,
  parseTomanToMinorUnits,
  subtractMinorUnits,
} from './money.js'

describe('parseTomanToMinorUnits', () => {
  it('parses integer Toman amounts', () => {
    expect(parseTomanToMinorUnits('1200')).toBe(12000n)
    expect(parseTomanToMinorUnits('۱٬۲۰۰')).toBe(12000n)
  })

  it('keeps one decimal place (one tenth of a Toman) exactly', () => {
    expect(parseTomanToMinorUnits('1200.5')).toBe(12005n)
    expect(parseTomanToMinorUnits('1,234.5')).toBe(12345n)
  })

  it('rejects values that cannot be represented exactly', () => {
    expect(() => parseTomanToMinorUnits('1200.55')).toThrow(/یک‌دهم/)
    expect(() => parseTomanToMinorUnits('1e3')).toThrow(/نامعتبر/)
    expect(() => parseTomanToMinorUnits('1.2.3')).toThrow(/نامعتبر/)
    expect(() => parseTomanToMinorUnits('')).toThrow(/خالی/)
    expect(() => parseTomanToMinorUnits(1200 as unknown as string)).toThrow(/رشته/)
  })

  it('keeps the sign of negative amounts', () => {
    expect(parseTomanToMinorUnits('-12.5')).toBe(-125n)
  })
})

describe('formatting', () => {
  it('formats minor units with Persian digits', () => {
    expect(formatMinorUnitsAsToman(12345n)).toBe('۱٬۲۳۴٫۵')
    expect(formatMinorUnitsAsToman(12000n)).toBe('۱٬۲۰۰')
    expect(formatMinorUnitsAsToman(-125n)).toBe('−۱۲٫۵')
  })

  it('derives Rial explicitly', () => {
    expect(formatMinorUnitsAsRial(12345n)).toBe('۱۲٬۳۴۵')
    expect(formatMinorUnitsAsRial(12000n)).toBe('۱۲٬۰۰۰')
  })

  it('round-trips through parsing', () => {
    for (const value of ['0', '1', '12.5', '1,234.5', '9999999.9']) {
      expect(parseTomanToMinorUnits(formatMinorUnitsAsToman(parseTomanToMinorUnits(value)))).toBe(
        parseTomanToMinorUnits(value),
      )
    }
  })
})

describe('arithmetic', () => {
  it('adds and subtracts without floating point drift', () => {
    expect(addMinorUnits(12005n, 5n)).toBe(12010n)
    expect(subtractMinorUnits(12005n, 12000n)).toBe(5n)
  })

  it('rejects fractional multipliers', () => {
    expect(() => multiplyMinorUnits(100n, -1n)).toThrow(/منفی/)
  })
})
