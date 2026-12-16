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
  let debitAccountId: string
  let creditAccountId: string
  let createBody: (idempotencyKey: string, credit?: string) => Record<string, unknown>

  const api = (path: string) => `/api/v1/journal${path}`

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
    expect(await context.prisma.journalEntry.count({ where: { organizationId } })).toBe(1)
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
    expect(assertJsonBody(foreignList).items).toHaveLength(0)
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
    expect(await context.prisma.journalEntry.count({ where: { organizationId } })).toBe(1)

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
    expect(await context.prisma.journalEntry.count({ where: { organizationId } })).toBe(1)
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
    expect(await context.prisma.journalEntry.count({ where: { organizationId } })).toBe(1)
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

  it('deactivates an organization without removing its history', async () => {
    const created = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
      .send(createBody(`retained-${randomUUID()}`))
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
    expect(await context.prisma.journalEntry.count({ where: { organizationId } })).toBe(1)
  })

  it('requires the CSRF header for state-changing requests', async () => {
    const response = await context.http
      .post(api(''))
      .set('Cookie', cookie)
      .send(createBody(`csrf-${randomUUID()}`))
    expect(response.status).toBe(401)
  })
})
