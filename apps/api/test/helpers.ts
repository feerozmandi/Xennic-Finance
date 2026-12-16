import { randomUUID } from 'node:crypto'
import request from 'supertest'
import type { PrismaService } from '../src/config/prisma.service.js'
import type { Role } from '../src/db/prisma.js'

/**
 * Integration tests only run when a real PostgreSQL instance is configured.
 * The application modules are imported lazily inside `createTestContext` so
 * that importing this helper (and therefore the test file) does not evaluate
 * `config/env.ts`, which requires a connection string.
 */
export const hasDatabase = Boolean(process.env.DATABASE_URL)

export type TestContext = {
  app: { close: () => Promise<void> }
  prisma: PrismaService
  http: ReturnType<typeof request>
}

export async function createTestContext(): Promise<TestContext> {
  const [{ bootstrapApplication }, { PrismaService }] = await Promise.all([
    import('../src/app/bootstrap.js'),
    import('../src/config/prisma.service.js'),
  ])

  const app = await bootstrapApplication({ quiet: true })
  await app.init()
  const prisma = app.get(PrismaService)

  return { app, prisma, http: request(app.getHttpServer()) }
}

export async function seedUser(
  prisma: PrismaService,
  options: {
    organizationId: string
    email: string
    displayName: string
    role: Role
    password: string
  },
): Promise<{ id: string; passwordHash: string }> {
  const { hashPassword } = await import('../src/modules/auth/passwords.js')
  const passwordHash = await hashPassword(options.password)
  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      organizationId: options.organizationId,
      email: options.email,
      displayName: options.displayName,
      passwordHash,
      role: options.role,
    },
  })
  return { id: user.id, passwordHash }
}

export async function cleanupOrganization(organizationId: string): Promise<void> {
  const { PrismaService } = await import('../src/config/prisma.service.js')
  const prisma = new PrismaService()
  try {
    await prisma.auditLog.deleteMany({ where: { organizationId } })
    await prisma.session.deleteMany({ where: { user: { organizationId } } })
    await prisma.user.deleteMany({ where: { organizationId } })
    // D-15: financial relations are RESTRICT, so cleanup deactivates the
    // organization instead of deleting it; its ledger rows are retained.
    await prisma.organization.update({ where: { id: organizationId }, data: { deletedAt: new Date() } })
  } finally {
    await prisma.close()
  }
}

/** Supertest returns a single string when only one Set-Cookie header exists. */
export function setCookieValues(headers: Record<string, unknown>): string[] {
  const raw = headers['set-cookie']
  if (raw === undefined || raw === null) return []
  return Array.isArray(raw) ? raw.map((value) => String(value)) : [String(raw)]
}

/** Builds a Cookie header from the response's Set-Cookie values. */
export function cookieHeader(headers: Record<string, unknown>): string {
  return setCookieValues(headers)
    .map((value) => value.split(';')[0])
    .filter(Boolean)
    .join('; ')
}

/** Fails with a readable message when a route unexpectedly returns no JSON. */
export function assertJsonBody(response: { body?: unknown }): Record<string, unknown> {
  if (!response.body || typeof response.body !== 'object') {
    throw new Error('پاسخ API شامل JSON نبود')
  }
  return response.body as Record<string, unknown>
}
