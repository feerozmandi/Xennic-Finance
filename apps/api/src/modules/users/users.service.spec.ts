import { describe, expect, it, vi } from 'vitest'
import { BadRequestException } from '@nestjs/common'
import { Role } from '../../db/prisma.js'
import { UsersService } from './users.service.js'
import { AuditService } from '../audit/audit.service.js'
import type { PrismaService } from '../../config/prisma.service.js'

const actor = {
  id: 'user-admin',
  organizationId: 'org-1',
  email: 'admin@example.com',
  displayName: 'مدیر',
  role: Role.ADMIN,
}

const buildService = (prisma: Record<string, unknown>) => {
  const audit = { record: vi.fn(async () => undefined), fromRequest: () => ({ organizationId: actor.organizationId, actorUserId: actor.id }) }
  const service = new UsersService(prisma as unknown as PrismaService, audit as unknown as AuditService)
  return { service, audit }
}

describe('UsersService authorization rules', () => {
  it('refuses to downgrade the last active OWNER', async () => {
    const prisma = {
      user: {
        findFirst: async () => ({ id: 'owner-1', role: Role.OWNER }),
        count: async () => 1,
        update: async () => ({}),
      },
    }
    const { service } = buildService(prisma)
    await expect(service.setStatus(actor, 'owner-1', false)).rejects.toThrow(BadRequestException)
  })

  it('refuses to let an ADMIN promote another user to OWNER', async () => {
    const prisma = { user: { findFirst: async () => ({ id: 'u-1', role: Role.VIEWER }) } }
    const { service } = buildService(prisma)
    await expect(service.changeRole(actor, 'u-1', Role.OWNER)).rejects.toThrow(BadRequestException)
  })

  it('refuses self-demotion', async () => {
    const prisma = { user: { findFirst: async () => ({ id: actor.id, role: Role.ADMIN }) } }
    const { service } = buildService(prisma)
    await expect(service.changeRole(actor, actor.id, Role.VIEWER)).rejects.toThrow(BadRequestException)
  })

  it('rejects a request for a user outside the organization', async () => {
    const prisma = { user: { findFirst: async () => null } }
    const { service } = buildService(prisma)
    await expect(service.get(actor.organizationId, 'foreign-user')).rejects.toThrow('کاربر یافت نشد')
  })

  it('lists users with bounded pagination', async () => {
    const prisma = {
      user: {
        findMany: async () => [{ id: 'u-1', email: 'a@b.c', displayName: 'A', role: Role.VIEWER, isActive: true, createdAt: new Date('2026-01-01') }],
        count: async () => 1,
      },
    }
    const { service } = buildService(prisma)
    const result = await service.list(actor.organizationId, { page: 1, pageSize: 500 })
    expect(result.total).toBe(1)
    expect(result.items[0]?.role).toBe(Role.VIEWER)
  })
})
