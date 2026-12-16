import { ConflictException, NotFoundException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { PrismaService } from '../../config/prisma.service.js'
import { AuditService } from '../audit/audit.service.js'
import { JournalEntryValidationError } from '../../accounting/journal.js'
import { JournalService } from './journal.service.js'

const storedLine = (side: 'DEBIT' | 'CREDIT', amount = 125) => ({
  id: `line-${side}`,
  accountId: 'account-1',
  side,
  amountMinor: { toFixed: () => String(amount) },
  memo: null,
  createdAt: new Date('2026-03-15T00:00:00.000Z'),
})

const storedEntry = (overrides: Record<string, unknown> = {}) => ({
  id: 'entry-1',
  organizationId: 'org-1',
  status: 'DRAFT',
  entryDate: new Date('2026-03-15T00:00:00.000Z'),
  description: 'انفرادی',
  version: 1,
  idempotencyKey: 'key-1',
  createdAt: new Date('2026-03-15T00:00:00.000Z'),
  updatedAt: new Date('2026-03-15T00:00:00.000Z'),
  deletedAt: null,
  lines: [storedLine('DEBIT'), storedLine('CREDIT')],
  ...overrides,
})

const buildService = (prisma: Record<string, unknown>) => {
  const audit = { record: vi.fn().mockResolvedValue(undefined) }
  const service = new JournalService(prisma as unknown as PrismaService, audit as unknown as AuditService)
  return { service, audit }
}

describe('JournalService', () => {
  it('creates a balanced draft and records an event', async () => {
    const entry = storedEntry()
    const tx = {
      journalEntry: { create: vi.fn().mockResolvedValue(entry) },
      journalLine: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
      journalEntryEvent: { create: vi.fn().mockResolvedValue({}) },
    }
    const prisma = {
      journalEntry: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
      },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    }
    const { service, audit } = buildService(prisma)

    const result = await service.create(
      { id: 'user-1', organizationId: 'org-1', role: 'ACCOUNTANT' },
      {
        entryDate: '2026-03-15',
        description: 'انفرادی',
        idempotencyKey: 'key-1',
        lines: [
          { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
          { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.5' },
        ],
      },
    )

    expect(result.replayed).toBe(false)
    expect(result.entry.lines[0]?.amountMinor).toBe('125')
    expect(tx.journalLine.createMany).toHaveBeenCalledTimes(1)
    expect(tx.journalEntryEvent.create).toHaveBeenCalledTimes(1)
    expect(audit.record).toHaveBeenCalledTimes(1)
  })

  it('replays an existing idempotency key without creating a new entry', async () => {
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(storedEntry()) },
      $transaction: vi.fn(),
    }
    const { service } = buildService(prisma)

    const result = await service.create(
      { id: 'user-1', organizationId: 'org-1', role: 'ACCOUNTANT' },
      {
        entryDate: '2026-03-15',
        idempotencyKey: 'key-1',
        lines: [{ accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' }],
      },
    )

    expect(result.replayed).toBe(true)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('rejects an unbalanced payload before writing', async () => {
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(),
    }
    const { service } = buildService(prisma)

    await expect(
      service.create(
        { id: 'user-1', organizationId: 'org-1', role: 'ACCOUNTANT' },
        {
          entryDate: '2026-03-15',
          idempotencyKey: 'key-2',
          lines: [
            { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
            { accountId: 'account-1', side: 'CREDIT', amountMinor: '12' },
          ],
        },
      ),
    ).rejects.toThrow(JournalEntryValidationError)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('rejects a stale version on update', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(storedEntry()) } }
    const { service } = buildService(prisma)

    await expect(
      service.update(
        { id: 'user-1', organizationId: 'org-1', role: 'ACCOUNTANT' },
        'entry-1',
        { version: 2, description: 'ویرایش' },
      ),
    ).rejects.toThrow(ConflictException)
  })

  it('returns not found for another organization', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(null) } }
    const { service } = buildService(prisma)

    await expect(
      service.get({ id: 'user-1', organizationId: 'org-1', role: 'ACCOUNTANT' }, 'entry-1'),
    ).rejects.toThrow(NotFoundException)
  })
})
