/**
 * One-time bootstrap: creates the first OWNER of an organization.
 *
 * Run manually with `npm run seed:owner -w @xennic/api` after migrations are
 * applied. Credentials come from environment variables and are never printed.
 */
import { randomUUID } from 'node:crypto'
import { PrismaService } from '../config/prisma.service.js'
import { env } from '../config/env.js'
import { assertPasswordPolicy, hashPassword } from '../modules/auth/passwords.js'

async function main(): Promise<void> {
  const email = env.XENNIC_OWNER_EMAIL
  const credential = env.XENNIC_OWNER_PASSWORD
  if (!email || !credential) {
    throw new Error('XENNIC_OWNER_EMAIL و XENNIC_OWNER_PASSWORD باید تنظیم شوند')
  }
  assertPasswordPolicy(credential, email)

  const prisma = new PrismaService()
  try {
    const existingUsers = await prisma.user.count()
    if (existingUsers > 0) {
      throw new Error('سازمان قبلاً راه‌اندازی شده است؛ اسکریپت مالک فقط برای پایگاه خالی است')
    }

    const organization = await prisma.organization.create({
      data: {
        id: randomUUID(),
        name: 'سازمان من',
        legalName: 'نام حقوقی سازمان',
      },
    })

    const passwordHash = await hashPassword(credential)
    await prisma.user.create({
      data: {
        id: randomUUID(),
        organizationId: organization.id,
        email: email.trim().toLowerCase(),
        displayName: 'مالک سازمان',
        passwordHash,
        role: 'OWNER',
      },
    })

    console.log(JSON.stringify({ event: 'owner.created', email: email.trim().toLowerCase() }))
  } finally {
    await prisma.$disconnect()
    await (prisma as PrismaService).close()
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ event: 'owner.bootstrap.failed', message: error instanceof Error ? error.message : String(error) }))
  process.exitCode = 1
})
