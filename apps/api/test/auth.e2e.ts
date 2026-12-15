import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createTestContext, cleanupOrganization, seedUser, hasDatabase } from './helpers.js'

const PASSWORD = 'Owner-Pass-2026'

describe.skipIf(!hasDatabase)('authentication and session API', () => {
  let context: Awaited<ReturnType<typeof createTestContext>>
  let organizationId: string
  let email: string
  let csrfToken: string
  let cookie: string

  beforeAll(async () => {
    context = await createTestContext()
    organizationId = randomUUID()
    email = `owner-${organizationId}@example.test`

    const prisma = context.prisma
    await prisma.organization.create({ data: { id: organizationId, name: 'آزمایشی', legalName: 'آزمایشی' } })
    await seedUser(context.prisma, { organizationId, email, displayName: 'مالک آزمایشی', role: 'OWNER', password: PASSWORD })
  })

  afterAll(async () => {
    await cleanupOrganization(organizationId)
    await context.app.close()
  })

  it('rejects an invalid password without revealing whether the account exists', async () => {
    const response = await context.http.post('/api/v1/auth/login').send({ email, password: 'wrong-password' })
    expect(response.status).toBe(401)
    expect(response.body.message).toBe('ایمیل یا پسورد اشتباه است')
  })

  it('issues a server-side session and CSRF token', async () => {
    const response = await context.http.post('/api/v1/auth/login').send({ email, password: PASSWORD })
    expect(response.status).toBe(200)
    expect(response.body.user.role).toBe('OWNER')
    expect(response.body.csrfToken).toBeTruthy()
    expect(response.body.token).toBeUndefined()

    const setCookie = response.headers['set-cookie'] as unknown as string[]
    expect(setCookie.some((cookie) => cookie.startsWith('xennic_session='))).toBe(true)
    expect(setCookie.some((cookie) => cookie.startsWith('xennic_csrf='))).toBe(true)

    csrfToken = response.body.csrfToken
    cookie = setCookie
      .map((value) => value.split(';')[0])
      .join('; ')
  })

  it('reports the current session', async () => {
    const response = await context.http.get('/api/v1/auth/session').set('Cookie', cookie)
    expect(response.status).toBe(200)
    expect(response.body.email).toBe(email)
  })

  it('rejects unauthenticated access to protected routes', async () => {
    const response = await context.http.get('/api/v1/users')
    expect(response.status).toBe(401)
  })

  it('rejects a stale session after logout', async () => {
    const response = await context.http
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken)
    expect(response.status).toBe(204)

    const after = await context.http.get('/api/v1/auth/session').set('Cookie', cookie)
    expect(after.status).toBe(401)
  })
})
