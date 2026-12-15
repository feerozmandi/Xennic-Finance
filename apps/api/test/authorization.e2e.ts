import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createTestContext, cleanupOrganization, seedUser, hasDatabase } from './helpers.js'

const PASSWORD = 'Viewer-Pass-2026'

describe.skipIf(!hasDatabase)('role-based authorization', () => {
  let context: Awaited<ReturnType<typeof createTestContext>>
  let organizationId: string
  let viewerCookie: string
  let adminCookie: string
  let viewerCsrf: string

  beforeAll(async () => {
    context = await createTestContext()
    organizationId = randomUUID()

    await context.prisma.organization.create({
      data: { id: organizationId, name: 'آزمایشی', legalName: 'آزمایشی' },
    })
    await seedUser(context.prisma, {
      organizationId,
      email: `admin-${organizationId}@example.test`,
      displayName: 'مدیر',
      role: 'ADMIN',
      password: PASSWORD,
    })
    await seedUser(context.prisma, {
      organizationId,
      email: `viewer-${organizationId}@example.test`,
      displayName: 'بیننده',
      role: 'VIEWER',
      password: PASSWORD,
    })

    const adminLogin = await context.http
      .post('/api/v1/auth/login')
      .send({ email: `admin-${organizationId}@example.test`, password: PASSWORD })
    const viewerLogin = await context.http
      .post('/api/v1/auth/login')
      .send({ email: `viewer-${organizationId}@example.test`, password: PASSWORD })

    adminCookie = (adminLogin.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ')
    viewerCsrf = viewerLogin.body.csrfToken
    viewerCookie = (viewerLogin.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ')
  })

  afterAll(async () => {
    await cleanupOrganization(organizationId)
    await context.app.close()
  })

  it('allows an ADMIN to list users', async () => {
    const response = await context.http.get('/api/v1/users').set('Cookie', adminCookie)
    expect(response.status).toBe(200)
    expect(Array.isArray(response.body.items)).toBe(true)
  })

  it('forbids a VIEWER from listing users', async () => {
    const response = await context.http.get('/api/v1/users').set('Cookie', viewerCookie)
    expect(response.status).toBe(403)
  })

  it('forbids a VIEWER from changing a role', async () => {
    const response = await context.http
      .patch('/api/v1/users/unknown/role')
      .set('Cookie', viewerCookie)
      .set('x-csrf-token', viewerCsrf)
      .send({ role: 'ADMIN' })
    expect(response.status).toBe(403)
  })

  it('requires the CSRF header for state-changing requests', async () => {
    const response = await context.http
      .patch('/api/v1/users/unknown/status')
      .set('Cookie', adminCookie)
      .send({ isActive: true })
    expect(response.status).toBe(401)
  })
})
