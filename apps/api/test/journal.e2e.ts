import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Prisma } from '../src/generated/prisma/client.js'
import {
  cleanupOrganization,
  createTestContext,
  hasDatabase,
} from './helpers.js'

const decimal = (value: string) => new Prisma.Decimal(value)

const ENTRY_DATE = new Date('2026-03-15T00:00:00.000Z')

const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined

/**
 * Raw statements surface as P2010; the driver's original SQLSTATE lives under
 * meta.driverAdapterError.cause.originalCode.
 */
const sqlState = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null) return undefined
  const meta = (error as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } }).meta
  return meta?.driverAdapterError?.cause?.originalCode ?? errorCode(error)
}

/** Asserts that an operation was rejected with the given SQLSTATE. */
const expectSqlState = async (operation: Promise<unknown>, state: string): Promise<void> => {
  try {
    await operation
  } catch (error) {
    expect(sqlState(error)).toBe(state)
    return
  }
  throw new Error(`انتظار بود عملیات با SQLSTATE ${state} رد شود`)
}

/** Raw insert of one line; the driver reports the real SQLSTATE (23514 from the trigger, 23503 from a missing FK). */
const insertLineRaw = (
  prisma: typeof context.prisma,
  organizationId: string,
  entryId: string,
  accountId: string,
  side: 'DEBIT' | 'CREDIT' = 'DEBIT',
  amountMinor = 125,
): Promise<unknown> =>
  Promise.resolve(
    prisma.$executeRawUnsafe(
      `INSERT INTO "JournalLine" ("id", "organizationId", "entryId", "accountId", "side", "amountMinor")
       VALUES (gen_random_uuid(), $1, $2, $3, '${side}', ${amountMinor})`,
      organizationId,
      entryId,
      accountId,
    ),
  )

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
    amountMinor = 125,
  ) =>
    context.prisma.journalLine.create({
      data: {
        id: randomUUID(),
        organizationId,
        entryId,
        accountId,
        side,
        amountMinor: decimal(String(amountMinor)),
      },
    })

  /** Two lines must land in one transaction: the balance check is deferred to commit. */
  const createBalancedPair = async (
    organizationId: string,
    entryId: string,
    accountId: string,
    amountMinor = 125,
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
    accountId = randomUUID()
    await context.prisma.account.create({
      data: {
        id: accountId,
        organizationId,
        code: '1000',
        name: 'صندوق',
        type: 'ASSET',
        normalBalance: 'DEBIT',
      },
    })
  })

  afterAll(async () => {
    await cleanupOrganization(organizationId)
    await context.app.close()
  })

  it('lets only one of two concurrent edits with the same version win', async () => {
    const { JournalService } = await import('../src/modules/journal/journal.service.js')
    const service = new JournalService(context.prisma, { record: async () => undefined } as never)
    const entryId = await createEntry(organizationId, `race-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    const actor = { id: randomUUID(), organizationId, role: 'ACCOUNTANT' as const }

    const results = await Promise.allSettled([
      service.update(actor, entryId, { version: 1, description: 'نسخهٔ اول' }),
      service.update(actor, entryId, { version: 1, description: 'نسخهٔ دوم' }),
    ])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    const stored = await context.prisma.journalEntry.findUnique({ where: { id: entryId } })
    expect(stored?.version).toBe(2)
  })

  it('diagnoses journalEntry updates and the posted-entry trigger', async () => {
    const entryId = await createEntry(organizationId, `diag-update-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)

    try {
      await context.prisma.journalEntry.update({ where: { id: entryId }, data: { description: 'از پریسا' } })
    } catch (error) {
      throw new Error(`prisma update failed: ${(error as { code?: string }).code} ${errorMessage(error)}`)
    }
    const viaPrisma = await context.prisma.journalEntry.findUnique({ where: { id: entryId } })
    const viaRaw = await context.prisma.$queryRawUnsafe<Array<{ description: string | null }>>(
      'SELECT "description" FROM "JournalEntry" WHERE "id" = $1',
      entryId,
    )
    if (viaPrisma?.description !== 'از پریسا' || viaRaw[0]?.description !== 'از پریسا') {
      await context.prisma.$executeRawUnsafe(
        'UPDATE "JournalEntry" SET "description" = $1 WHERE "id" = $2',
        'از رو',
        entryId,
      )
      const afterRaw = await context.prisma.$queryRawUnsafe<Array<{ description: string | null }>>(
        'SELECT "description" FROM "JournalEntry" WHERE "id" = $1',
        entryId,
      )
      const count = await context.prisma.$queryRawUnsafe<Array<{ total: string }>>(
        'SELECT COUNT(*)::text AS total FROM "JournalEntry" WHERE "id" = $1',
        entryId,
      )
      throw new Error(
        `update did not persist: prisma=${viaPrisma?.description} raw=${viaRaw[0]?.description} afterRaw=${afterRaw[0]?.description} rows=${count[0]?.total}`,
      )
    }

    await context.prisma.$executeRawUnsafe(
      'UPDATE "JournalEntry" SET "status" = \'POSTED\' WHERE "id" = $1',
      entryId,
    )
    const posted = await context.prisma.$queryRawUnsafe<Array<{ status: string }>>(
      'SELECT "status" FROM "JournalEntry" WHERE "id" = $1',
      entryId,
    )
    if (posted[0]?.status !== 'POSTED') throw new Error(`status did not persist: ${posted[0]?.status}`)

    try {
      await context.prisma.$executeRawUnsafe(
        'UPDATE "JournalEntry" SET "description" = $1 WHERE "id" = $2',
        'دوم',
        entryId,
      )
    } catch (error) {
      throw new Error(`raw update of POSTED entry rejected with ${sqlState(error)}`)
    }
    throw new Error('raw update of a POSTED entry was not rejected')
  })

  it('accepts a balanced line set that belongs to the same organization', async () => {
    const entryId = await createEntry(organizationId, `balanced-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(2)
  })

  it('rejects an unbalanced entry at commit time', async () => {
    const entryId = await createEntry(organizationId, `unbalanced-${randomUUID()}`)
    await expectSqlState(insertLineRaw(context.prisma, organizationId, entryId, accountId), '23514')
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(0)
  })

  it('rejects a line whose organization differs from the entry', async () => {
    const otherOrganizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: otherOrganizationId, name: 'دیگر', legalName: 'دیگر' },
    })
    const entryId = await createEntry(organizationId, `cross-entry-${randomUUID()}`)

    await expectSqlState(insertLineRaw(context.prisma, otherOrganizationId, entryId, accountId), '23514')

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

    await expectSqlState(insertLineRaw(context.prisma, organizationId, entryId, otherAccount.id), '23514')

    await context.prisma.organization.delete({ where: { id: otherOrganizationId } })
  })

  it('rejects a line that references a missing entry', async () => {
    await expectSqlState(insertLineRaw(context.prisma, organizationId, randomUUID(), accountId), '23514')
  })

  it('rejects a line that references a missing account', async () => {
    const entryId = await createEntry(organizationId, `missing-account-${randomUUID()}`)
    await expectSqlState(insertLineRaw(context.prisma, organizationId, entryId, randomUUID()), '23514')
  })

  it('rejects update and delete of lines on a posted entry', async () => {
    const entryId = await createEntry(organizationId, `posted-lines-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    await context.prisma.journalEntry.update({ where: { id: entryId }, data: { status: 'POSTED' } })
    const line = await context.prisma.journalLine.findFirst({ where: { entryId } })
    if (!line) throw new Error('خط دفتر ایجاد نشد')

    await expectSqlState(
      context.prisma.$executeRawUnsafe(
        'UPDATE "JournalLine" SET "amountMinor" = 130 WHERE "id" = $1',
        line.id,
      ),
      '23514',
    )
    await expectSqlState(
      context.prisma.$executeRawUnsafe('DELETE FROM "JournalLine" WHERE "id" = $1', line.id),
      '23514',
    )
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(2)
  })

  it('rejects update and delete of a posted entry', async () => {
    const entryId = await createEntry(organizationId, `posted-entry-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)
    await context.prisma.journalEntry.update({ where: { id: entryId }, data: { status: 'POSTED' } })

    await expectSqlState(
      context.prisma.$executeRawUnsafe(
        'UPDATE "JournalEntry" SET "description" = $1 WHERE "id" = $2',
        'تغییر ممنوع',
        entryId,
      ),
      '23514',
    )
    await expectSqlState(
      context.prisma.$executeRawUnsafe('DELETE FROM "JournalEntry" WHERE "id" = $1', entryId),
      '23514',
    )
    expect(await context.prisma.journalEntry.count({ where: { id: entryId } })).toBe(1)
  })

  it('soft deletes without removing rows', async () => {
    const entryId = await createEntry(organizationId, `soft-delete-${randomUUID()}`)
    await createBalancedPair(organizationId, entryId, accountId)

    await context.prisma.journalEntry.update({
      where: { id: entryId },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    })

    const entry = await context.prisma.journalEntry.findUnique({ where: { id: entryId } })
    expect(entry?.deletedAt).not.toBeNull()
    expect(await context.prisma.journalLine.count({ where: { entryId } })).toBe(2)
  })
})
