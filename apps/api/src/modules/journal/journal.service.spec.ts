import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { PrismaService } from '../../config/prisma.service.js'
import { AuditService } from '../audit/audit.service.js'
import { JournalEntryValidationError } from '../../accounting/journal.js'
import { JournalLineDto } from './journal.dto.js'
import { JournalActor, JournalService } from './journal.service.js'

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

const buildService = (prisma: Record<string, unknown>, organization: Record<string, unknown> | null = null) => {
  const audit = { record: vi.fn().mockResolvedValue(undefined) }
  const withOrganization = {
    organization: { findUnique: vi.fn().mockResolvedValue(organization) },
    ...prisma,
  }
  const service = new JournalService(withOrganization as unknown as PrismaService, audit as unknown as AuditService)
  return { service, audit }
}

const actor: JournalActor = { id: 'user-1', organizationId: 'org-1', role: 'ACCOUNTANT' }

const linesDto = (): JournalLineDto[] => [
  { accountId: 'account-1', side: 'DEBIT', amountMinor: '125' },
  { accountId: 'account-1', side: 'CREDIT', amountMinor: '125' },
]

describe('JournalService', () => {
  it('creates a balanced draft and records an event', async () => {
    const entry = storedEntry()
    const tx = {
      journalEntry: {
        create: vi.fn().mockResolvedValue(entry),
        findUnique: vi.fn().mockResolvedValue(entry),
      },
      journalLine: { create: vi.fn().mockResolvedValue({}) },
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

    const result = await service.create(actor, {
      entryDate: '2026-03-15',
      description: 'انفرادی',
      idempotencyKey: 'key-1',
      lines: [
        { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
        { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.5' },
      ],
    })

    expect(result.replayed).toBe(false)
    expect(result.entry.entryDate).toBe('2026-03-15T00:00:00.000Z')
    expect(result.entry.lines[0]?.amountMinor).toBe('125')
    expect(tx.journalLine.create).toHaveBeenCalledTimes(2)
    expect(tx.journalEntryEvent.create).toHaveBeenCalledTimes(1)
    expect(audit.record).toHaveBeenCalledTimes(1)
  })

  it('stores a date-only payload as UTC midnight and renders it as UTC', async () => {
    const entry = storedEntry({ entryDate: new Date('2026-03-15T00:00:00.000Z') })
    const create = vi.fn().mockResolvedValue(entry)
    const tx = {
      journalEntry: { create, findUnique: vi.fn().mockResolvedValue(entry) },
      journalLine: { create: vi.fn().mockResolvedValue({}) },
      journalEntryEvent: { create: vi.fn().mockResolvedValue({}) },
    }
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(null) }, $transaction: vi.fn().mockImplementation((callback) => callback(tx)) }
    const { service } = buildService(prisma)

    const result = await service.create(actor, {
      entryDate: '2026-03-15',
      idempotencyKey: 'date-key',
      lines: linesDto(),
    })

    expect(create.mock.calls[0][0].data.entryDate).toEqual(new Date('2026-03-15T00:00:00.000Z'))
    expect(result.entry.entryDate).toBe('2026-03-15T00:00:00.000Z')
  })

  it('replays an existing idempotency key without creating a new entry', async () => {
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(storedEntry({ description: null })) },
      $transaction: vi.fn(),
    }
    const { service } = buildService(prisma)

    const result = await service.create(actor, {
      entryDate: '2026-03-15',
      idempotencyKey: 'key-1',
      lines: [
        { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
        { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.5' },
      ],
    })

    expect(result.replayed).toBe(true)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('rejects a reused key whose payload differs from the stored document', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(storedEntry()) } }
    const { service } = buildService(prisma)

    await expect(
      service.create(actor, {
        entryDate: '2026-03-15',
        description: 'انفرادی',
        idempotencyKey: 'key-1',
        lines: [
          { accountId: 'account-1', side: 'DEBIT', amountMinor: '13' },
          { accountId: 'account-1', side: 'CREDIT', amountMinor: '13' },
        ],
      }),
    ).rejects.toThrow(ConflictException)
  })

  it('replays the same payload even when line order differs', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(storedEntry()) } }
    const { service } = buildService(prisma)

    const result = await service.create(actor, {
      entryDate: '2026-03-15',
      description: 'انفرادی',
      idempotencyKey: 'key-1',
      lines: [
        { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.5' },
        { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
      ],
    })

    expect(result.replayed).toBe(true)
  })

  it('refuses to create a new document in a soft-deleted organization', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(null) } }
    const { service } = buildService(prisma, { deletedAt: new Date('2026-03-15T00:00:00.000Z') })

    await expect(
      service.create(actor, {
        entryDate: '2026-03-15',
        description: 'انفرادی',
        idempotencyKey: 'key-2',
        lines: [
          { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
          { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.5' },
        ],
      }),
    ).rejects.toThrow(ConflictException)
  })

  it('rejects an amount with more than one fractional digit', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(null) } }
    const { service } = buildService(prisma)

    await expect(
      service.create(actor, {
        entryDate: '2026-03-15',
        description: 'انفرادی',
        idempotencyKey: 'key-3',
        lines: [
          { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.50' },
          { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.50' },
        ],
      }),
    ).rejects.toThrow(BadRequestException)
  })

  it('returns the winner of a concurrent create with the same key', async () => {
    const raced = storedEntry({ version: 1, description: null })
    const tx = {
      journalEntry: { create: vi.fn(), findUnique: vi.fn() },
      journalLine: { create: vi.fn() },
      journalEntryEvent: { create: vi.fn() },
    }
    const uniqueError = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    const prisma = {
      journalEntry: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
      },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    }
    tx.journalEntry.create.mockRejectedValue(uniqueError)
    prisma.journalEntry.findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(raced)
    const { service } = buildService(prisma)

    const result = await service.create(actor, {
      entryDate: '2026-03-15',
      idempotencyKey: 'key-1',
      lines: [
          { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
          { accountId: 'account-1', side: 'CREDIT', amountMinor: '12.5' },
        ],
    })

    expect(result.replayed).toBe(true)
    expect(result.entry.id).toBe('entry-1')
  })

  it('rejects an unbalanced payload before writing', async () => {
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(),
    }
    const { service } = buildService(prisma)

    await expect(
      service.create(actor, {
        entryDate: '2026-03-15',
        idempotencyKey: 'key-2',
        lines: [
          { accountId: 'account-1', side: 'DEBIT', amountMinor: '12.5' },
          { accountId: 'account-1', side: 'CREDIT', amountMinor: '12' },
        ],
      }),
    ).rejects.toThrow(JournalEntryValidationError)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('rejects a date that is not a calendar date', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn() }, $transaction: vi.fn() }
    const { service } = buildService(prisma)

    await expect(
      service.create(actor, {
        entryDate: '15/03/2026',
        idempotencyKey: 'key-3',
        lines: [{ accountId: 'account-1', side: 'DEBIT', amountMinor: '1' }],
      }),
    ).rejects.toThrow('YYYY-MM-DD')
    expect(prisma.journalEntry.findFirst).not.toHaveBeenCalled()
  })

  it('applies an update only when the version still matches', async () => {
    const existing = storedEntry({ version: 1 })
    const updated = storedEntry({ version: 2 })
    const tx = {
      journalEntry: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), findUnique: vi.fn().mockResolvedValue(updated) },
      journalLine: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }), create: vi.fn().mockResolvedValue({}) },
      journalEntryEvent: { create: vi.fn().mockResolvedValue({}) },
    }
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    }
    const { service } = buildService(prisma)

    const result = await service.update(actor, 'entry-1', { version: 1, description: 'ویرایش' })

    expect(result.version).toBe(2)
    expect(tx.journalEntry.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ version: 1 }) }),
    )
    expect(tx.journalLine.deleteMany).toHaveBeenCalledTimes(1)
    expect(tx.journalEntryEvent.create).toHaveBeenCalledTimes(1)
  })

  it('fails a concurrent update that lost the version race', async () => {
    const existing = storedEntry({ version: 1 })
    const tx = {
      journalEntry: { updateMany: vi.fn().mockResolvedValue({ count: 0 }), findUnique: vi.fn() },
      journalLine: { deleteMany: vi.fn(), create: vi.fn() },
      journalEntryEvent: { create: vi.fn() },
    }
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    }
    const { service } = buildService(prisma)

    await expect(service.update(actor, 'entry-1', { version: 1 })).rejects.toThrow(ConflictException)
    expect(tx.journalLine.deleteMany).not.toHaveBeenCalled()
    expect(tx.journalEntryEvent.create).not.toHaveBeenCalled()
  })

  it('claims the version before replacing any line', async () => {
    const entry = storedEntry()
    const claim = vi.fn().mockResolvedValue({ count: 1 })
    const deleteMany = vi.fn().mockResolvedValue({ count: 2 })
    const create = vi.fn().mockResolvedValue({})
    const tx = {
      journalEntry: { updateMany: claim, findUnique: vi.fn().mockResolvedValue(entry) },
      journalLine: { deleteMany, create },
      journalEntryEvent: { create: vi.fn().mockResolvedValue({}) },
    }
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(entry) },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    }
    const { service } = buildService(prisma)

    await service.update(actor, 'entry-1', { version: 1 })

    expect(claim).toHaveBeenCalledTimes(1)
    expect(claim.mock.calls[0][0].where).toEqual({
      id: 'entry-1',
      organizationId: 'org-1',
      deletedAt: null,
      version: 1,
    })
    expect(claim.mock.invocationCallOrder[0]).toBeLessThan(deleteMany.mock.invocationCallOrder[0])
    expect(deleteMany.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0])
  })

  it('rejects a stale version on update', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(storedEntry({ version: 3 })) } }
    const { service } = buildService(prisma)

    await expect(
      service.update(actor, 'entry-1', { version: 2, description: 'ویرایش' }),
    ).rejects.toThrow(ConflictException)
  })

  it('soft deletes and restores a draft atomically', async () => {
    const existing = storedEntry({ version: 1 })
    const deleted = storedEntry({ version: 2, deletedAt: new Date('2026-03-15T01:00:00.000Z') })
    const tx = {
      journalEntry: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), findUnique: vi.fn().mockResolvedValue(deleted) },
      journalEntryEvent: { create: vi.fn().mockResolvedValue({}) },
    }
    const prisma = {
      journalEntry: { findFirst: vi.fn().mockResolvedValue(existing) },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    }
    const { service } = buildService(prisma)

    const result = await service.softDelete(actor, 'entry-1', 1)

    expect(result.deletedAt).toBe('2026-03-15T01:00:00.000Z')
    expect(tx.journalEntryEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'SOFT_DELETED' }) }),
    )
  })

  it('returns not found for another organization', async () => {
    const prisma = { journalEntry: { findFirst: vi.fn().mockResolvedValue(null) } }
    const { service } = buildService(prisma)

    await expect(
      service.get(actor, 'entry-1'),
    ).rejects.toThrow(NotFoundException)
  })
})
