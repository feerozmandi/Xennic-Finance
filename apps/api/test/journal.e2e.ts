import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Prisma } from '../src/generated/prisma/client.js'
import {
  cleanupOrganization,
  createTestContext,
  hasDatabase,
} from './helpers.js'

type ConstraintError = { code?: string; message?: string }

const expectConstraintViolation = async (operation: Promise<unknown>): Promise<void> => {
  try {
    await operation
  } catch (error) {
    expect(isConstraintViolation(error)).toBe(true)
    return
  }
  throw new Error('انتظار بود عملیات توسط تریگر پایگاه داده رد شود')
}

const isConstraintViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as ConstraintError).code === '23514'

const decimal = (value: string) => new Prisma.Decimal(value)

describe.skipIf(!hasDatabase)('journal ledger constraints', () => {
  let context: Awaited<ReturnType<typeof createTestContext>>
  let organizationId: string

  beforeAll(async () => {
    context = await createTestContext()
    organizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: organizationId, name: 'آزمایشی', legalName: 'آزمایشی' },
    })
  })

  afterAll(async () => {
    const prisma = context.prisma
    if (organizationId) {
      await prisma.journalEntryEvent.deleteMany({ where: { organizationId } })
      await prisma.journalLine.deleteMany({ where: { organizationId } })
      await prisma.journalEntry.deleteMany({ where: { organizationId } })
      await prisma.account.deleteMany({ where: { organizationId } })
    }
    await cleanupOrganization(organizationId)
    await context.app.close()
  })

  it('rejects an unbalanced entry at commit time', async () => {
    const account = await context.prisma.account.findFirst({ where: { organizationId } })
    const entryId = randomUUID()
    await context.prisma.journalEntry.create({
      data: {
        id: entryId,
        organizationId,
        status: 'DRAFT',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        idempotencyKey: `unbalanced-${entryId}`,
      },
    })

    await expectConstraintViolation(
      context.prisma.journalLine.create({
        data: {
          id: randomUUID(),
          organizationId,
          entryId,
          accountId: account?.id ?? '',
          side: 'DEBIT',
          amountMinor: decimal('125'),
        },
      }),
    )
  })

  it('rejects a line that crosses organizations', async () => {
    const account = await context.prisma.account.findFirst({ where: { organizationId } })
    const otherOrganizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: otherOrganizationId, name: 'دیگر', legalName: 'دیگر' },
    })
    const entryId = randomUUID()
    await context.prisma.journalEntry.create({
      data: {
        id: entryId,
        organizationId,
        status: 'DRAFT',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        idempotencyKey: `cross-org-${entryId}`,
      },
    })

    await expectConstraintViolation(
      context.prisma.journalLine.create({
        data: {
          id: randomUUID(),
          organizationId: otherOrganizationId,
          entryId,
          accountId: account?.id ?? '',
          side: 'DEBIT',
          amountMinor: decimal('125'),
        },
      }),
    )

    await context.prisma.organization.delete({ where: { id: otherOrganizationId } })
  })

  it('makes a posted entry immutable', async () => {
    const account = await context.prisma.account.findFirst({ where: { organizationId } })
    const entryId = randomUUID()
    await context.prisma.journalEntry.create({
      data: {
        id: entryId,
        organizationId,
        status: 'DRAFT',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        idempotencyKey: `posted-${entryId}`,
      },
    })
    await context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId: account?.id ?? '',
        side: 'DEBIT',
        amountMinor: decimal('125'),
      },
    })
    await context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId: account?.id ?? '',
        side: 'CREDIT',
        amountMinor: decimal('125'),
      },
    })

    await context.prisma.journalEntry.update({
      where: { id: entryId },
      data: { status: 'POSTED' },
    })

    await expectConstraintViolation(
      context.prisma.journalEntry.update({
        where: { id: entryId },
        data: { description: 'تغییر ممنوع' },
      }),
    )
  })

  it('records soft deletion without removing rows', async () => {
    const account = await context.prisma.account.findFirst({ where: { organizationId } })
    const entryId = randomUUID()
    await context.prisma.journalEntry.create({
      data: {
        id: entryId,
        organizationId,
        status: 'DRAFT',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        idempotencyKey: `deleted-${entryId}`,
      },
    })
    await context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId: account?.id ?? '',
        side: 'DEBIT',
        amountMinor: decimal('125'),
      },
    })
    await context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId: account?.id ?? '',
        side: 'CREDIT',
        amountMinor: decimal('125'),
      },
    })

    await context.prisma.journalEntry.update({
      where: { id: entryId },
      data: { deletedAt: new Date() },
    })

    const reloaded = await context.prisma.journalEntry.findUnique({ where: { id: entryId } })
    expect(reloaded?.deletedAt).not.toBeNull()
    const lines = await context.prisma.journalLine.count({ where: { entryId } })
    expect(lines).toBe(2)
  })

  it('exposes a stable payload for a draft', async () => {
    const account = await context.prisma.account.findFirst({ where: { organizationId } })
    const entryId = randomUUID()
    await context.prisma.journalEntry.create({
      data: {
        id: entryId,
        organizationId,
        status: 'DRAFT',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        idempotencyKey: `view-${entryId}`,
      },
    })
    await context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId: account?.id ?? '',
        side: 'DEBIT',
        amountMinor: decimal('125'),
      },
    })
    await context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId: account?.id ?? '',
        side: 'CREDIT',
        amountMinor: decimal('125'),
      },
    })

    const reloaded = await context.prisma.journalEntry.findFirst({
      where: { id: entryId },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    expect(reloaded?.lines).toHaveLength(2)
    expect(reloaded?.lines[0]?.amountMinor.toFixed()).toBe('125')
  })
})
