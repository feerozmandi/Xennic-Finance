/**
 * Domain rules for a draft journal entry.
 *
 * The ledger balances on minor-unit integers; nothing in this module converts
 * monetary values to floating point. Balance and line validation are pure so
 * they can be exercised without a database.
 */

import { MAX_MINOR_UNITS, addMinorUnits } from './money.js'

export type JournalLineSide = 'DEBIT' | 'CREDIT'

export type JournalLineDraft = {
  accountId: string
  side: JournalLineSide
  amountMinor: bigint
  memo?: string | null
}

export type JournalEntryDraft = {
  organizationId: string
  entryDate: Date
  description?: string | null
  lines: JournalLineDraft[]
}

export class JournalEntryValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JournalEntryValidationError'
  }
}

/** Validates the shape and the monetary bounds of a single line. */
export const validateJournalLine = (line: JournalLineDraft): void => {
  if (typeof line.accountId !== 'string' || line.accountId.trim().length === 0) {
    throw new JournalEntryValidationError('حساب دفتر برای خط الزامی است')
  }
  if (line.side !== 'DEBIT' && line.side !== 'CREDIT') {
    throw new JournalEntryValidationError('سمت خط دفتر نامعتبر است')
  }
  if (typeof line.amountMinor !== 'bigint') {
    throw new JournalEntryValidationError('مبلغ خط باید عدد صحیح دقیق (bigint) باشد')
  }
  if (line.amountMinor <= 0n) {
    throw new JournalEntryValidationError('مبلغ خط باید مثبت باشد')
  }
  if (line.amountMinor > MAX_MINOR_UNITS) {
    throw new JournalEntryValidationError('مبلغ خط از ظرفیت NUMERIC(24,0) بیشتر است')
  }
}

/** Validates the whole draft and returns the debit and credit totals. */
export const validateJournalEntry = (entry: JournalEntryDraft): { debit: bigint; credit: bigint } => {
  if (typeof entry.organizationId !== 'string' || entry.organizationId.trim().length === 0) {
    throw new JournalEntryValidationError('سازمان برای سند الزامی است')
  }
  if (!(entry.entryDate instanceof Date) || Number.isNaN(entry.entryDate.getTime())) {
    throw new JournalEntryValidationError('تاریخ سند نامعتبر است')
  }
  if (!Array.isArray(entry.lines) || entry.lines.length === 0) {
    throw new JournalEntryValidationError('سند باید حداقل یک خط دفتر داشته باشد')
  }
  for (const line of entry.lines) validateJournalLine(line)

  let debit = 0n
  let credit = 0n
  for (const line of entry.lines) {
    if (line.side === 'DEBIT') debit = addMinorUnits(debit, line.amountMinor)
    else credit = addMinorUnits(credit, line.amountMinor)
  }
  if (debit !== credit) {
    throw new JournalEntryValidationError(
      `سند متوازن نیست: بدهکار ${debit.toString()}، بستانکار ${credit.toString()}`,
    )
  }
  return { debit, credit }
}
