import { describe, expect, it } from 'vitest'
import {
  MAX_MINOR_UNITS,
  formatMinorUnitsAsDecimal,
  parseAmountMinorUnits,
} from './money.js'

describe('parseAmountMinorUnits', () => {
  it('parses whole toman and single-digit fractions', () => {
    expect(parseAmountMinorUnits('12')).toBe(120n)
    expect(parseAmountMinorUnits('12.5')).toBe(125n)
    expect(parseAmountMinorUnits('0.5')).toBe(5n)
    expect(parseAmountMinorUnits(' ۱۲.۵ ')).toBe(125n)
  })

  it('rejects two fractional digits instead of rounding', () => {
    expect(() => parseAmountMinorUnits('12.50')).toThrow(/یک رقم اعشاری/)
    expect(() => parseAmountMinorUnits('12.55')).toThrow(/یک رقم اعشاری/)
  })

  it('rejects grouping separators, exponents and whitespace', () => {
    expect(() => parseAmountMinorUnits('1,234.5')).toThrow(/جداکننده/)
    expect(() => parseAmountMinorUnits('۱٬۲۳۴٫۵')).toThrow(/جداکننده/)
    expect(() => parseAmountMinorUnits('1.5e3')).toThrow(/علمی/)
    expect(() => parseAmountMinorUnits('1 234')).toThrow(/جداکننده/)
  })

  it('rejects zero, negative and oversized amounts', () => {
    expect(() => parseAmountMinorUnits('0')).toThrow(/صفر/)
    expect(() => parseAmountMinorUnits('-1')).toThrow(/منفی/)
    expect(() => parseAmountMinorUnits(String(MAX_MINOR_UNITS + 1n))).toThrow(/NUMERIC\(24,0\)/)
  })
})

describe('formatMinorUnitsAsDecimal', () => {
  it('renders whole and fractional amounts without trailing zeros', () => {
    expect(formatMinorUnitsAsDecimal(120n)).toBe('12')
    expect(formatMinorUnitsAsDecimal(125n)).toBe('12.5')
    expect(formatMinorUnitsAsDecimal(5n)).toBe('0.5')
  })
})
