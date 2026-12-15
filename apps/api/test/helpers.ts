import { randomUUID } from 'node:crypto'
import { NestFactory } from '@nestjs/core'
import request from 'supertest'
import { AppModule } from '../src/app.module.js'
import { PrismaService } from '../src/config/prisma.service.js'
import { hashPassword } from '../src/modules/auth/passwords.js'
import type { Role } from '../src/db/prisma.js'

export const hasDatabase = Boolean(process.env.DATABASE_URL)

export type TestContext = {
  app: Awaited<ReturnType<typeof NestFactory.create>>
  prisma: PrismaService
  http: ReturnType<typeof request>
}

export async function createTestContext(): Promise<TestContext> {
  const app = await NestFactory.create(AppModule, { logger: false })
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
  const prisma = new PrismaService()
  try {
    await prisma.auditLog.deleteMany({ where: { organizationId } })
    await prisma.session.deleteMany({
      where: { user: { organizationId } },
    })
    await prisma.user.deleteMany({ where: { organizationId } })
    await prisma.organization.deleteMany({ where: { id: organizationId } })
  } finally {
    await prisma.close()
  }
}

export function cookieHeader(setCookie: string[] | undefined): string {
  return (setCookie ?? [])
    .map((cookie) => cookie.split(';')[0])
    .filter(Boolean)
    .join('; ')
}
