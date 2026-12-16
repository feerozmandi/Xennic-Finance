import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Prisma } from '../src/generated/prisma/client.js'
import type { AuditService } from '../src/modules/audit/audit.service.js'
import {
  cleanupOrganization,
  createTestContext,
  hasDatabase,
} from './helpers.js'

type ConstraintError = { code?: string; message?: string }

const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null ? (error as ConstraintError).code : undefined

const describeError = (error: unknown): string => {
  if (typeof error !== 'object' || error === null) return String(error)
  const candidate = error as { code?: string; meta?: Record<string, unknown>; message?: string }
  const meta = candidate.meta ?? {}
  return JSON.stringify({
    code: candidate.code ?? null,
    meta: Object.keys(meta).length === 0
      ? null
      : Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, String(v).slice(0, 120)])),
    message: candidate.message?.split('\n')[0]?.slice(0, 100) ?? null,
  })
}

/**
 * A rejected statement. Prisma maps foreign keys to P2003, a deferred
 * constraint raised at COMMIT to P2014, and trigger-raised check violations to
 * P2023; none of them exposes the raw SQLSTATE as `error.code`.
 */
const expectConstraintViolation = async (operation: Promise<unknown>): Promise<void> => {
  try {
    await operation
  } catch (error) {
    const code = errorCode(error)
    if (!['P2003', 'P2014', 'P2023', '23514'].includes(code ?? '')) {
      throw new Error(`کد غیرمنتظره در رد عملیات: ${describeError(error)}`)
    }
    return
  }
  throw new Error('انتظار بود عملیات توسط تریگر پایگاه داده رد شود')
}

const decimal = (value: string) => new Prisma.Decimal(value)

const ENTRY_DATE = new Date('2026-03-15T00:00:00.000Z')

describe.skipIf(!hasDatabase)('journal ledger constraints', () => {
  let context: Awaited<ReturnType<typeof createTestContext>>
  let organizationId: string
  let accountId: string

  const createEntry = async (organizationId: string, key: string): Promise<string> => {
    const entry = await context.prisma.journalEntry.create({
      data: {
        id: randomUUID(),
        organizationId,
        status: 'DRAFT',
        entryDate: ENTRY_DATE,
        idempotencyKey: key,
      },
    })
    return entry.id
  }

  const createLine = (
    organizationId: string,
    entryId: string,
    accountId: string,
    side: 'DEBIT' | 'CREDIT',
    amountMinor: string,
  ) =>
    context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId,
        side,
        amountMinor: decimal(amountMinor),
      },
    })

  /** Two lines must land in one transaction: the balance check is deferred to commit. */
  const createBalancedPair = async (
    organizationId: string,
    entryId: string,
    accountId: string,
    amountMinor = '125',
  ): Promise<void> => {
    await context.prisma.$transaction([
      createLine(organizationId, entryId, accountId, 'DEBIT', amountMinor),
      createLine(organizationId, entryId, accountId, 'CREDIT', amountMinor),
    ])
  }

  beforeAll(async () => {
    context = await createTestContext()
    organizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: organizationId, name: 'آزمایشی', legalName: 'آزمایشی' },
    })
    const account = await context.prisma.account.create({
      data: {
        id: randomUUID(),
        organizationId,
        code: '1000',
        name: 'صندوق نقدی',
        type: 'ASSET',
        normalBalance: 'DEBIT',
      },
    })
    accountId = account.id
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

  it('reports the error thrown by JournalService.create for a balanced draft', async () => {
    const { JournalService } = await import('../src/modules/journal/journal.service.js')
    const service = new JournalService(context.prisma, {
      record: async () => undefined,
    } as unknown as import('../src/modules/audit/audit.service.js').AuditService)
    try {
      await service.create(
        { id: 'probe-user', organizationId, role: 'ACCOUNTANT' },
        {
          entryDate: '2026-03-15',
          description: 'پروب',
          idempotencyKey: `probe-${randomUUID()}`,
          lines: [
            { accountId, side: 'DEBIT', amountMinor: '12.5' },
            { accountId, side: 'CREDIT', amountMinor: '12.5' },
          ],
        },
      )
    } catch (error) {
      const candidate = error as { code?: string; meta?: Record<string, unknown>; message?: string }
      throw new Error(
        `service create failed: code=${candidate.code} meta=${JSON.stringify(candidate.meta ?? null)} message=${candidate.message}`,
      )
    }
    throw new Error('service create unexpectedly succeeded')
  })

  it('accepts a balanced line set that belongs to the same organization', async () => {
    const entryId = await createEntry(organizationId, `balanced-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(2)
  })

  it('rejects an unbalanced entry at commit time', async () => {
    const entryId = await createEntry(organizationId, `unbalanced-${randomUUID()}`)
    await expectConstraintViolation(createLine(organizationId, entryId, accountId, 'DEBIT', '125'))
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(0)
  })

  it('rejects a line whose organization differs from the entry', async () => {
    const otherOrganizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: otherOrganizationId, name: 'دیگر', legalName: 'دیگر' },
    })
    const entryId = await createEntry(organizationId, `cross-entry-${randomUUID()}`)

    // هر دو ردیف مرجع موجودند؛ پس تنها منبع رد، تریگر هم‌ارزی سازمان است.
    await expectConstraintViolation(createLine(otherOrganizationId, entryId, accountId, 'DEBIT', '125'))

    await context.prisma.organization.delete({ where: { id: otherOrganizationId } })
  })

  it('rejects a line whose organization differs from the account', async () => {
    const otherOrganizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: otherOrganizationId, name: 'دیگر', legalName: 'دیگر' },
    })
    const otherAccount = await context.prisma.account.create({
      data: {
        id: randomUUID(),
        organizationId: otherOrganizationId,
        code: '2000',
        name: 'دریافت‌ها',
        type: 'REVENUE',
        normalBalance: 'CREDIT',
      },
    })
    const entryId = await createEntry(organizationId, `cross-account-${randomUUID()}`)

    await expectConstraintViolation(createLine(organizationId, entryId, otherAccount.id, 'DEBIT', '125'))

    await context.prisma.organization.delete({ where: { id: otherOrganizationId } })
  })

  it('rejects a line that references a missing entry', async () => {
    await expectConstraintViolation(
      createLine(organizationId, randomUUID(), accountId, 'DEBIT', '125'),
    )
  })

  it('rejects a line that references a missing account', async () => {
    const entryId = await createEntry(organizationId, `missing-account-${randomUUID()}`)
    await expectConstraintViolation(createLine(organizationId, entryId, randomUUID(), 'DEBIT', '125'))
  })

  it('rejects update and delete of lines on a posted entry', async () => {
    const entryId = await createEntry(organizationId, `posted-lines-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    await context.prisma.journalEntry.update({ where: { id: entryId }, data: { status: 'POSTED' } })
    const line = await context.prisma.journalLine.findFirst({ where: { entryId } })
    if (!line) throw new Error('خط دفتر ایجاد نشد')

    await expectConstraintViolation(
      context.prisma.journalLine.update({
        where: { id: line.id },
        data: { amountMinor: decimal('130') },
      }),
    )
    await expectConstraintViolation(
      context.prisma.journalLine.delete({ where: { id: line.id } }),
    )
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(2)
  })

  it('rejects update and delete of a posted entry', async () => {
    const entryId = await createEntry(organizationId, `posted-entry-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    await context.prisma.journalEntry.update({ where: { id: entryId }, data: { status: 'POSTED' } })

    await expectConstraintViolation(
      context.prisma.journalEntry.update({
        where: { id: entryId },
        data: { description: 'تغییر ممنوع' },
      }),
    )
    await expectConstraintViolation(context.prisma.journalEntry.delete({ where: { id: entryId } }))
    expect(await context.prisma.journalEntry.count({ where: { id: entryId } })).toBe(1)
  })

  it('records soft deletion without removing rows', async () => {
    const entryId = await createEntry(organizationId, `deleted-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)

    await context.prisma.journalEntry.update({
      where: { id: entryId },
      data: { deletedAt: new Date() },
    })

    const reloaded = await context.prisma.journalEntry.findUnique({ where: { id: entryId } })
    expect(reloaded?.deletedAt).not.toBeNull()
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(2)
  })

  it('exposes a stable payload for a draft', async () => {
    const entryId = await createEntry(organizationId, `view-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)

    const reloaded = await context.prisma.journalEntry.findFirst({
      where: { id: entryId },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    expect(reloaded?.lines).toHaveLength(2)
    expect(reloaded?.lines[0]?.amountMinor.toFixed()).toBe('125')
  })
})
