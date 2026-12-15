import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  assertJsonBody,
  cleanupOrganization,
  createTestContext,
  cookieHeader,
  hasDatabase,
  seedUser,
  setCookieValues,
} from './helpers.js'

/**
 * Generated at runtime so CI never carries a reusable credential literal.
 * The policy requires at least one Latin letter and one digit.
 */
const SESSION_PASSWORD = `${randomBytes(8).toString('hex')}Abcd`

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

    await context.prisma.organization.create({
      data: { id: organizationId, name: 'آزمایشی', legalName: 'آزمایشی' },
    })
    await seedUser(context.prisma, {
      organizationId,
      email,
      displayName: 'مالک آزمایشی',
      role: 'OWNER',
      password: SESSION_PASSWORD,
    })
  })

  afterAll(async () => {
    await cleanupOrganization(organizationId)
    await context.app.close()
  })

  it('rejects an invalid password without revealing whether the account exists', async () => {
    const response = await context.http
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password' })
    expect(response.status).toBe(401)
    expect(assertJsonBody(response).message).toBe('ایمیل یا پسورد اشتباه است')
  })

  it('issues a server-side session and CSRF token', async () => {
    const response = await context.http
      .post('/api/v1/auth/login')
      .send({ email, password: SESSION_PASSWORD })

    expect(response.status).toBe(200)
    const body = assertJsonBody(response)
    expect(body.user).toMatchObject({ email, role: 'OWNER' })
    expect(typeof body.csrfToken).toBe('string')
    expect(body.token).toBeUndefined()

    const cookies = setCookieValues(response.headers)
    expect(cookies.some((cookie) => cookie.startsWith('xennic_session='))).toBe(true)
    expect(cookies.some((cookie) => cookie.startsWith('xennic_csrf='))).toBe(true)

    csrfToken = String(body.csrfToken)
    cookie = cookieHeader(response.headers)
  })

  it('reports the current session', async () => {
    const response = await context.http.get('/api/v1/auth/session').set('Cookie', cookie)
    expect(response.status).toBe(200)
    expect(assertJsonBody(response).email).toBe(email)
  })

  it('rejects an unknown session token', async () => {
    const response = await context.http
      .get('/api/v1/auth/session')
      .set('Cookie', 'xennic_session=not-a-real-token')
    expect(response.status).toBe(401)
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
