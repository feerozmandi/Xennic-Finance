import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  assertJsonBody,
  cleanupOrganization,
  cookieHeader,
  createTestContext,
  hasDatabase,
  seedUser,
} from './helpers.js'

const loginValue = `${randomBytes(8).toString('hex')}Abcd`

describe.skipIf(!hasDatabase)('journal API', () => {
  let context: Awaited<ReturnType<typeof createTestContext>>
  let organizationId: string
  let otherOrganizationId: string
  let cookie: string
  let csrfToken: string
  let otherCookie: string
  let otherCsrfToken: string
  let ownerCookie: string
  let ownerCsrfToken: string
  let otherOwnerCookie: string
  let otherOwnerCsrfToken: string
  let debitAccountId: string
  let creditAccountId: string
  let otherDebitAccountId: string
  let otherCreditAccountId: string
  let otherEntryId: string
  let createBody: (idempotencyKey: string, credit?: string) => Record<string, unknown>

  const api = (path: string) => `/api/v1/journal${path}`
  const entryCountForKey = (key: string) =>
    context.prisma.journalEntry.count({ where: { organizationId, idempotencyKey: key } })

  beforeAll(async () => {
    context = await createTestContext()
    organizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: organizationId, name: 'آزمایشی', legalName: 'آزمایشی' },
    })
    for (const [code, name, type, normalBalance] of [
      ['1000', 'صندوق', 'ASSET', 'DEBIT'],
      ['4000', 'درآمد', 'REVENUE', 'CREDIT'],
    ] as const) {
      const id = randomUUID()
      if (code === '1000') debitAccountId = id
      else creditAccountId = id
      await context.prisma.account.create({
        data: { id, organizationId, code, name, type, normalBalance },
      })
    }
    createBody = (idempotencyKey: string, credit = '12.5') => ({
      entryDate: '2026-03-15',
      description: 'انفرادی',
      idempotencyKey,
      lines: [
        { accountId: debitAccountId, side: 'DEBIT', amountMinor: '12.5' },
        { accountId: creditAccountId, side: 'CREDIT', amountMinor: credit },
      ],
    })

    await seedUser(context.prisma, {
      organizationId,
      email: `accountant-${organizationId}@example.test`,
      displayName: 'حسابدار',
      role: 'ACCOUNTANT',
      password: loginValue,
    })

    const login = await context.http
      .post('/api/v1/auth/login')
      .send({ email: `accountant-${organizationId}@example.test`, password: loginValue })
    expect(login.status).toBe(200)
    cookie = cookieHeader(login.headers)
    csrfToken = String(assertJsonBody(login).csrfToken)

    otherOrganizationId = randomUUID()
    await context.prisma.organization.create({
      data: { id: otherOrganizationId, name: 'دیگر', legalName: 'دیگر' },
    })
    for (const [code, name, type, normalBalance] of [
      ['1000', 'دارایی سازمان دوم', 'ASSET', 'DEBIT'],
      ['4000', 'درآمد سازمان دوم', 'REVENUE', 'CREDIT'],
    ] as const) {
      const id = randomUUID()
      if (code === '1000') otherDebitAccountId = id
      else otherCreditAccountId = id
      await context.prisma.account.create({
        data: { id, organizationId: otherOrganizationId, code, name, type, normalBalance },
      })
    }
    await seedUser(context.prisma, {
      organizationId: otherOrganizationId,
      email: `viewer-${otherOrganizationId}@example.test`,
      displayName: 'بیننده',
      role: 'VIEWER',
      password: loginValue,
    })
    const otherLogin = await context.http
      .post('/api/v1/auth/login')
      .send({ email: `viewer-${otherOrganizationId}@example.test`, password: loginValue })
    otherCookie = cookieHeader(otherLogin.headers)
    otherCsrfToken = String(assertJsonBody(otherLogin).csrfToken)

    await seedUser(context.prisma, {
      organizationId: otherOrganizationId,
      email: `owner-${otherOrganizationId}@example.test`,
      displayName: 'مالک سازمان دوم',
      role: 'OWNER',
      password: loginValue,
    })
    const otherOwnerLogin = await context.http
      .post('/api/v1/auth/login')
      .send({ email: `owner-${otherOrganizationId}@example.test`, password: loginValue })
    expect(otherOwnerLogin.status).toBe(200)
    otherOwnerCookie = cookieHeader(otherOwnerLogin.headers)
    otherOwnerCsrfToken = String(assertJsonBody(otherOwnerLogin).csrfToken)

    const secondOrganizationEntry = await context.http
      .post(api(''))
      .set('Cookie', otherOwnerCookie)
      .set('x-csrf-token', otherOwnerCsrfToken)
      .send({
        entryDate: '2026-03-15',
        description: 'سند آزمایشی سازمان دوم',
        idempotencyKey: `org-b-ledger-${randomUUID()}`,
        lines: [
          { accountId: otherDebitAccountId, side: 'DEBIT', amountMinor: '15' },
          { accountId: otherCreditAccountId, side: 'CREDIT', amountMinor: '15' },
        ],
      })
    expect(secondOrganizationEntry.status).toBe(201)
    otherEntryId = String(assertJsonBody(secondOrganizationEntry).entry.id)

    await seedUser(context.prisma, {
      organizationId,
      email: `owner-${organizationId}@example.test`,
      displayName: 'صاحب‌راهنما',
      role: 'OWNER',
      password: loginValue,
    })
    const ownerLogin = await context.http
      .post('/api/v1/auth/login')
      .send({ email: `owner-${organizationId}@example.test`, password: loginValue })
    ownerCookie = cookieHeader(ownerLogin.headers)
    ownerCsrfToken = String(assertJsonBody(ownerLogin).csrfToken)
  })

  afterAll(async () => {
    await cleanupOrganization(organizationId)
    await cleanupOrganization(otherOrganizationId)
    await context.app.close()
  })

  it('creates a draft with a date-only payload', async () => {
    const response = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`created-${randomUUID()}`))
    expect(response.status).toBe(201)
    const body = assertJsonBody(response)
    expect(body.replayed).toBe(false)
    expect(body.entry.entryDate).toBe('2026-03-15T00:00:00.000Z')
    expect(body.entry.status).toBe('DRAFT')
    expect(body.entry.lines).toHaveLength(2)
  })

  it('replays the same idempotency key instead of duplicating the entry', async () => {
    const key = `replay-${randomUUID()}`
    const first = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(key))
    const second = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(key))
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(assertJsonBody(second).replayed).toBe(true)
    expect(assertJsonBody(second).entry.id).toBe(assertJsonBody(first).entry.id)
    expect(await entryCountForKey(key)).toBe(1)
  })

  it('isolates entries across organizations', async () => {
    const created = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`isolated-${randomUUID()}`))
    const entryId = String(assertJsonBody(created).entry.id)

    const foreign = await context.http.get(api(`/${entryId}`)).set('Cookie', otherCookie)
    expect(foreign.status).toBe(404)
    const foreignList = await context.http.get(api('')).set('Cookie', otherCookie)
    expect(foreignList.status).toBe(200)

    const foreignListBody = assertJsonBody(foreignList)
    expect(foreignListBody.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: otherEntryId })]),
    )
    expect(foreignListBody.items).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: entryId })]),
    )
  })

  it('rejects a stale version with 409', async () => {
    const created = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`conflict-${randomUUID()}`))
    const entryId = String(assertJsonBody(created).entry.id)

    const response = await context.http
      .patch(api(`/${entryId}`))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send({ version: 99, description: 'نسخه ناسازگار' })
    expect(response.status).toBe(409)
  })

  it('lets only one of two concurrent edits with the same version win', async () => {
    const created = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`race-${randomUUID()}`))
    const entryId = String(assertJsonBody(created).entry.id)

    const [first, second] = await Promise.all([
      context.http
        .patch(api(`/${entryId}`))
        .set('Cookie', cookie)
        .set('x-csrf-token', csrfToken)
        .send({ version: 1, description: 'نسخهٔ اول' }),
      context.http
        .patch(api(`/${entryId}`))
        .set('Cookie', cookie)
        .set('x-csrf-token', csrfToken)
        .send({ version: 1, description: 'نسخهٔ دوم' }),
    ])

    expect([first.status, second.status].sort()).toEqual([200, 409])
    const stored = await context.prisma.journalEntry.findUnique({ where: { id: entryId } })
    expect(stored?.version).toBe(2)
    expect(stored?.description).toBe('نسخهٔ اول')
    // Only the winner may write an update event; a lost race must not leave an orphan event.
    const events = await context.prisma.journalEntryEvent.count({ where: { entryId, eventType: 'UPDATED' } })
    expect(events).toBe(1)
  })

  it('does not duplicate an entry when the same key arrives twice concurrently', async () => {
    const key = `concurrent-${randomUUID()}`
    const body = createBody(key)
    const [first, second] = await Promise.all([
      context.http.post(api('')).set('Cookie', cookie).set('x-csrf-token', csrfToken).send(body),
      context.http.post(api('')).set('Cookie', cookie).set('x-csrf-token', csrfToken).send(body),
    ])

    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    const firstBody = assertJsonBody(first)
    const secondBody = assertJsonBody(second)
    expect(firstBody.entry.id).toBe(secondBody.entry.id)
    expect([firstBody.replayed, secondBody.replayed].filter(Boolean)).toHaveLength(1)
    expect(await entryCountForKey(key)).toBe(1)

    const events = await context.prisma.journalEntryEvent.count({ where: { entryId: firstBody.entry.id } })
    expect(events).toBe(1)
  })

  it('rejects a reused key whose payload differs', async () => {
    const key = `conflict-${randomUUID()}`
    const first = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(key))
    expect(first.status).toBe(201)
    const firstBody = assertJsonBody(first)

    const variants = [
      { ...createBody(key), description: 'پرداخت متفاوت' },
      { ...createBody(key), entryDate: '2026-03-16' },
      { ...createBody(key), lines: [{ ...createBody(key).lines[0], accountId: creditAccountId }, { ...createBody(key).lines[1] }] },
      {
        ...createBody(key),
        lines: [
          { ...createBody(key).lines[0], amountMinor: '13' },
          { ...createBody(key).lines[1], amountMinor: '13' },
        ],
      },
    ]

    for (const variant of variants) {
      const response = await context.http
        .post(api(''))
        .set('Cookie', cookie)
        .set('x-csrf-token', csrfToken)
        .send(variant)
      expect(response.status, JSON.stringify(variant)).toBe(409)
    }

    const stored = await context.prisma.journalEntry.findUnique({ where: { id: firstBody.entry.id } })
    expect(stored?.description).toBe('انفرادی')
    expect(await entryCountForKey(key)).toBe(1)
    expect(await context.prisma.journalEntryEvent.count({ where: { entryId: firstBody.entry.id } })).toBe(1)
  })

  it('does not treat a trailing-zero amount as the same canonical value', async () => {
    const key = `canonical-${randomUUID()}`
    const first = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(key, '12.5'))
    const second = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(key, '12.50'))

    expect(first.status).toBe(201)
    expect(second.status).toBe(400)
    expect(await entryCountForKey(key)).toBe(1)
  })

  it('rejects an unbalanced payload', async () => {
    const response = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`unbalanced-${randomUUID()}`, '12'))
    expect(response.status).toBe(400)
  })

  it('denies a VIEWER the write permission', async () => {
    const response = await context.http
      .post(api(''))
      .set('Cookie', otherCookie)
      .set('x-csrf-token', otherCsrfToken)
      .send(createBody(`viewer-${randomUUID()}`))
    expect(response.status).toBe(403)
  })

  it('rejects cross-organization soft delete without changing organization or ledger data', async () => {
    const organizationBefore = await context.prisma.organization.findUnique({
      where: { id: otherOrganizationId },
      select: { deletedAt: true },
    })
    const accountsBefore = await context.prisma.account.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: { id: 'asc' },
      select: { id: true, organizationId: true, code: true, name: true, type: true, normalBalance: true, isActive: true },
    })
    const entriesBefore = await context.prisma.journalEntry.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: { id: 'asc' },
      select: { id: true, organizationId: true, status: true, entryDate: true, description: true, idempotencyKey: true, version: true, deletedAt: true },
    })
    const linesBefore = (await context.prisma.journalLine.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: { id: 'asc' },
      select: { id: true, organizationId: true, entryId: true, accountId: true, side: true, amountMinor: true, memo: true },
    })).map((line) => ({ ...line, amountMinor: line.amountMinor.toString() }))
    const eventsBefore = await context.prisma.journalEntryEvent.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      select: { id: true, organizationId: true, entryId: true, eventType: true, actorUserId: true, occurredAt: true, beforeState: true, afterState: true, reason: true, correlationId: true },
    })
    const matchingAuditBefore = await context.prisma.auditLog.findMany({
      where: { action: 'organization.soft_deleted', entityType: 'organization', entityId: otherOrganizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, organizationId: true, actorUserId: true, action: true, entityType: true, entityId: true, metadata: true, createdAt: true },
    })

    const response = await context.http
      .delete(`/api/v1/organizations/${otherOrganizationId}`)
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrfToken)
      .send({ reason: 'درخواست بین‌سازمانی' })

    expect(response.status).toBe(404)
    expect(await context.prisma.organization.findUnique({
      where: { id: otherOrganizationId },
      select: { deletedAt: true },
    })).toEqual(organizationBefore)
    expect(await context.prisma.account.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: { id: 'asc' },
      select: { id: true, organizationId: true, code: true, name: true, type: true, normalBalance: true, isActive: true },
    })).toEqual(accountsBefore)
    expect(await context.prisma.journalEntry.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: { id: 'asc' },
      select: { id: true, organizationId: true, status: true, entryDate: true, description: true, idempotencyKey: true, version: true, deletedAt: true },
    })).toEqual(entriesBefore)
    const linesAfter = (await context.prisma.journalLine.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: { id: 'asc' },
      select: { id: true, organizationId: true, entryId: true, accountId: true, side: true, amountMinor: true, memo: true },
    })).map((line) => ({ ...line, amountMinor: line.amountMinor.toString() }))
    expect(linesAfter).toEqual(linesBefore)
    expect(await context.prisma.journalEntryEvent.findMany({
      where: { organizationId: otherOrganizationId },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      select: { id: true, organizationId: true, entryId: true, eventType: true, actorUserId: true, occurredAt: true, beforeState: true, afterState: true, reason: true, correlationId: true },
    })).toEqual(eventsBefore)
    expect(await context.prisma.auditLog.findMany({
      where: { action: 'organization.soft_deleted', entityType: 'organization', entityId: otherOrganizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, organizationId: true, actorUserId: true, action: true, entityType: true, entityId: true, metadata: true, createdAt: true },
    })).toEqual(matchingAuditBefore)
    expect(entriesBefore.some((entry) => entry.id === otherEntryId)).toBe(true)
    expect(linesBefore.length).toBeGreaterThan(0)
    expect(eventsBefore.some((event) => event.entryId === otherEntryId)).toBe(true)
  })

  it('denies VIEWER soft delete without changing organization or ledger state', async () => {
    const before = await context.prisma.organization.findUnique({
      where: { id: otherOrganizationId },
      select: { deletedAt: true },
    })
    const accountCountBefore = await context.prisma.account.count({ where: { organizationId: otherOrganizationId } })
    const entryCountBefore = await context.prisma.journalEntry.count({ where: { organizationId: otherOrganizationId } })
    const lineCountBefore = await context.prisma.journalLine.count({ where: { organizationId: otherOrganizationId } })
    const eventCountBefore = await context.prisma.journalEntryEvent.count({ where: { organizationId: otherOrganizationId } })
    const response = await context.http
      .delete(`/api/v1/organizations/${otherOrganizationId}`)
      .set('Cookie', otherCookie)
      .set('x-csrf-token', otherCsrfToken)
      .send({ reason: 'viewer must be denied' })

    expect(response.status).toBe(403)
    expect(await context.prisma.organization.findUnique({
      where: { id: otherOrganizationId },
      select: { deletedAt: true },
    })).toEqual(before)
    expect(await context.prisma.account.count({ where: { organizationId: otherOrganizationId } })).toBe(accountCountBefore)
    expect(await context.prisma.journalEntry.count({ where: { organizationId: otherOrganizationId } })).toBe(entryCountBefore)
    expect(await context.prisma.journalLine.count({ where: { organizationId: otherOrganizationId } })).toBe(lineCountBefore)
    expect(await context.prisma.journalEntryEvent.count({ where: { organizationId: otherOrganizationId } })).toBe(eventCountBefore)
  })

  it('allows OWNER B to soft-delete organization B and retains its financial history', async () => {
    const auditCountBefore = await context.prisma.auditLog.count({
      where: { organizationId: otherOrganizationId, action: 'organization.soft_deleted', entityId: otherOrganizationId },
    })
    const response = await context.http
      .delete(`/api/v1/organizations/${otherOrganizationId}`)
      .set('Cookie', otherOwnerCookie)
      .set('x-csrf-token', otherOwnerCsrfToken)
      .send({ reason: 'owner deactivates own organization' })

    expect(response.status).toBe(200)
    expect(assertJsonBody(response).deletedAt).toBeTruthy()
    expect((await context.prisma.organization.findUnique({ where: { id: otherOrganizationId } }))?.deletedAt).not.toBeNull()
    expect(await context.prisma.account.count({ where: { organizationId: otherOrganizationId } })).toBe(2)
    expect(await context.prisma.journalEntry.count({ where: { organizationId: otherOrganizationId, id: otherEntryId } })).toBe(1)
    expect(await context.prisma.journalLine.count({ where: { organizationId: otherOrganizationId, entryId: otherEntryId } })).toBe(2)
    expect(await context.prisma.journalEntryEvent.count({ where: { organizationId: otherOrganizationId, entryId: otherEntryId } })).toBe(1)
    expect(await context.prisma.auditLog.count({
      where: { organizationId: otherOrganizationId, action: 'organization.soft_deleted', entityId: otherOrganizationId },
    })).toBe(auditCountBefore + 1)
  })

  it('deactivates an organization without removing its history', async () => {
    const key = `retained-${randomUUID()}`
    const created = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(key))
    const entryId = String(assertJsonBody(created).entry.id)

    const deactivated = await context.http
      .delete(`/api/v1/organizations/${organizationId}`)
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrfToken)
      .send({ reason: 'آزمایش نهایی' })
    expect(deactivated.status).toBe(200)

    const blocked = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`after-deactivation-${randomUUID()}`))
    expect(blocked.status).toBe(409)

    const history = await context.http.get(api(`/${entryId}`)).set('Cookie', cookie)
    expect(history.status).toBe(200)
    expect(await entryCountForKey(key)).toBe(1)
  })

  it('requires the CSRF header for state-changing requests', async () => {
    const response = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .send(createBody(`csrf-${randomUUID()}`))
    expect(response.status).toBe(401)
  })
})
