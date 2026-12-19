import { ConflictException, NotFoundException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { OrganizationsService } from './organizations.service.js'

const actor = { id: 'owner-a', organizationId: 'org-a', role: 'OWNER' as const }
const org = (id: string, deletedAt: Date | null = null) => ({
  id,
  name: `Organization ${id}`,
  legalName: `Legal ${id}`,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  deletedAt,
})

const buildService = (organization: ReturnType<typeof org> | null) => {
  const prisma = {
    organization: {
      findUnique: vi.fn().mockResolvedValue(organization),
      update: vi.fn().mockImplementation(async ({ where, data }) => ({
        ...organization!,
        ...data,
        id: where.id,
        updatedAt: new Date('2026-01-03T00:00:00.000Z'),
      })),
    },
  }
  const audit = { record: vi.fn().mockResolvedValue(undefined) }
  return { service: new OrganizationsService(prisma as never, audit as never), prisma, audit }
}

describe('OrganizationsService.softDelete', () => {
  it('rejects an OWNER targeting another organization before any read or side effect', async () => {
    const { service, prisma, audit } = buildService(org('org-b'))

    await expect(service.softDelete(actor, 'org-b', 'cross-tenant attempt')).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.organization.findUnique).not.toHaveBeenCalled()
    expect(prisma.organization.update).not.toHaveBeenCalled()
    expect(audit.record).not.toHaveBeenCalled()
  })

  it('allows an OWNER to soft-delete their own organization and records the existing audit action', async () => {
    const { service, prisma, audit } = buildService(org('org-a'))

    const result = await service.softDelete(actor, 'org-a', 'owner request')

    expect(prisma.organization.findUnique).toHaveBeenCalledOnce()
    expect(prisma.organization.findUnique).toHaveBeenCalledWith({ where: { id: 'org-a' } })
    expect(prisma.organization.update).toHaveBeenCalledOnce()
    expect(result.id).toBe('org-a')
    expect(result.deletedAt).toBeTruthy()
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: 'org-a',
      actorUserId: 'owner-a',
      action: 'organization.soft_deleted',
      entityId: 'org-a',
    }))
  })

  it('preserves not-found behavior for an absent same-organization target', async () => {
    const { service, prisma, audit } = buildService(null)

    await expect(service.softDelete(actor, 'org-a')).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.organization.update).not.toHaveBeenCalled()
    expect(audit.record).not.toHaveBeenCalled()
  })

  it('preserves conflict behavior for an already deactivated organization', async () => {
    const { service, prisma, audit } = buildService(org('org-a', new Date('2026-01-01T00:00:00.000Z')))

    await expect(service.softDelete(actor, 'org-a')).rejects.toBeInstanceOf(ConflictException)
    expect(prisma.organization.update).not.toHaveBeenCalled()
    expect(audit.record).not.toHaveBeenCalled()
  })
})
