import { describe, expect, it } from 'vitest'
import { formatRial, formatToman, parseToman, toPersianDigits } from './format.js'

describe('parseToman', () => {
  it('parses whole tomans', () => {
    expect(parseToman('1200')).toBe(12000n)
    expect(parseToman('۱٬۲۰۰')).toBe(12000n)
  })

  it('parses tenths of a Toman', () => {
    expect(parseToman('12.5')).toBe(125n)
    expect(parseToman('۱۲٫۵')).toBe(125n)
  })

  it('accepts Latin and Persian separators', () => {
    expect(parseToman('1,234.5')).toBe(12345n)
    expect(parseToman('1٬234٫5')).toBe(12345n)
  })

  it('rejects values that are not precise to one tenth', () => {
    expect(() => parseToman('1.23')).toThrow('فرمت مبلغ نامعتبر است')
    expect(() => parseToman('abc')).toThrow('فرمت مبلغ نامعتبر است')
    expect(() => parseToman('')).toThrow('فرمت مبلغ نامعتبر است')
  })

  it('keeps the sign', () => {
    expect(parseToman('-12.5')).toBe(-125n)
    expect(parseToman('−12.5')).toBe(-125n)
  })
})

describe('formatToman', () => {
  it('formats with Persian digits and grouping', () => {
    expect(formatToman(12000n)).toBe('۱٬۲۰۰')
    expect(formatToman(125n)).toBe('۱۲٫۵')
    expect(formatToman(0n)).toBe('۰')
  })

  it('uses a minus sign for negative values', () => {
    expect(formatToman(-125n)).toBe('−۱۲٫۵')
  })

  it('formats Rial as ten times the Toman value', () => {
    expect(formatRial(125n)).toBe('۱۲۵')
    expect(formatRial(12000n)).toBe('۱۲٬۰۰۰')
  })
})

describe('toPersianDigits', () => {
  it('maps Latin digits to Persian digits', () => {
    expect(toPersianDigits('2026-12-15')).toBe('۲۰۲۶-۱۲-۱۵')
  })
})
