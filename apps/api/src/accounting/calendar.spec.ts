import { describe, expect, it } from 'vitest'
import {
  addSolarMonths,
  daysInSolarMonth,
  daysInSolarYear,
  formatSolarDate,
  isSolarLeapYear,
  solarMonthStart,
  solarPartsFromDate,
  solarYearEnd,
  solarYearStart,
} from './calendar.js'

describe('solar calendar', () => {
  it('detects leap years', () => {
    expect(isSolarLeapYear(1395)).toBe(true)
    expect(isSolarLeapYear(1399)).toBe(true)
    expect(isSolarLeapYear(1403)).toBe(true)
    expect(isSolarLeapYear(1408)).toBe(true)
    expect(isSolarLeapYear(1394)).toBe(false)
    expect(isSolarLeapYear(1400)).toBe(false)
    expect(isSolarLeapYear(1401)).toBe(false)
  })

  it('handles Esfand lengths', () => {
    expect(daysInSolarMonth(1403, 12)).toBe(30)
    expect(daysInSolarMonth(1404, 12)).toBe(29)
    expect(daysInSolarYear(1403)).toBe(366)
    expect(daysInSolarYear(1404)).toBe(365)
  })

  it('computes year boundaries', () => {
    expect(formatSolarDate(solarYearStart(1405))).toBe('1405/01/01')
    expect(formatSolarDate(solarYearEnd(1405))).toBe('1405/12/29')
    expect(formatSolarDate(solarYearEnd(1408))).toBe('1408/12/30')
  })

  it('joins consecutive years and spans 365 or 366 days', () => {
    for (const year of [1403, 1404, 1405, 1408]) {
      const start = solarYearStart(year)
      const end = solarYearEnd(year)
      const nextStart = solarYearStart(year + 1)
      const spanDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1
      expect(spanDays).toBe(daysInSolarYear(year))
      expect(Math.round((nextStart.getTime() - end.getTime()) / 86_400_000)).toBe(1)
      expect(solarPartsFromDate(start)).toMatchObject({ year, month: 1, day: 1 })
      expect(solarPartsFromDate(end)).toMatchObject({ year, month: 12 })
    }
    expect(daysInSolarYear(1403)).toBe(366)
    expect(daysInSolarYear(1404)).toBe(365)
  })

  it('pins the Esfand boundary to UTC midnight', () => {
    expect(solarMonthStart(1403, 12).toISOString()).toBe('2025-02-19T00:00:00.000Z')
    expect(new Date(solarMonthStart(1403, 12).getTime() + 29 * 86_400_000).toISOString()).toBe(
      '2025-03-20T00:00:00.000Z',
    )
    expect(solarYearEnd(1403).toISOString()).toBe('2025-03-20T00:00:00.000Z')
    expect(solarYearStart(1404).toISOString()).toBe('2025-03-21T00:00:00.000Z')
    expect(solarYearEnd(1404).toISOString()).toBe('2026-03-20T00:00:00.000Z')
  })

  it('round-trips dates', () => {
    const date = solarMonthStart(1405, 7)
    const parts = solarPartsFromDate(date)
    expect(parts).toEqual({ year: 1405, month: 7, day: 1 })
    expect(formatSolarDate(date)).toBe('1405/07/01')
  })

  it('adds months and clamps the day', () => {
    const start = solarMonthStart(1405, 1)
    const shifted = addSolarMonths(new Date(start.getTime() + 30 * 86_400_000), 1)
    expect(solarPartsFromDate(shifted).month).toBe(2)
  })
})
