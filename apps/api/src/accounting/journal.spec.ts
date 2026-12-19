import { describe, expect, it } from 'vitest'
import {
  JournalEntryValidationError,
  validateJournalEntry,
  validateJournalLine,
} from './journal.js'

const line = (side: 'DEBIT' | 'CREDIT', amountMinor: bigint, accountId = 'account-1') => ({
  accountId,
  side,
  amountMinor,
})

describe('journal domain', () => {
  it('accepts a balanced draft', () => {
    const result = validateJournalEntry({
      organizationId: 'org-1',
      entryDate: new Date('2026-03-15T00:00:00.000Z'),
      lines: [line('DEBIT', 1250n), line('CREDIT', 1250n)],
    })
    expect(result).toEqual({ debit: 1250n, credit: 1250n })
  })

  it('rejects unbalanced drafts', () => {
    expect(() =>
      validateJournalEntry({
        organizationId: 'org-1',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        lines: [line('DEBIT', 1250n), line('CREDIT', 1200n)],
      }),
    ).toThrow(JournalEntryValidationError)
  })

  it('rejects zero, negative and oversized lines', () => {
    expect(() => validateJournalLine(line('DEBIT', 0n))).toThrow(/مثبت/)
    expect(() => validateJournalLine(line('DEBIT', -10n))).toThrow(/مثبت/)
    expect(() => validateJournalLine(line('DEBIT', 10n ** 24n))).toThrow(/ظرفیت/)
  })

  it('requires at least one line', () => {
    expect(() => validateJournalEntry({ organizationId: 'org-1', entryDate: new Date(), lines: [] })).toThrow(
      /حداقل یک خط/,
    )
  })
})
