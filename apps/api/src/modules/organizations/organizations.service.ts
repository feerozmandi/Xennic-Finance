import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../config/prisma.service.js'
import { AuditService } from '../audit/audit.service.js'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'

export type OrganizationSummary = {
  id: string
  name: string
  legalName: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

type OrganizationActor = Pick<AuthenticatedUser, 'id' | 'organizationId' | 'role'>

@Injectable()
export class OrganizationsService {
  private readonly logger = new Logger(OrganizationsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Deactivates an organization; financial history is never removed. */
  async softDelete(actor: OrganizationActor, organizationId: string, reason?: string): Promise<OrganizationSummary> {
    // An OWNER may deactivate only their active organization. Check scope
    // before reading the target so cross-organization requests have no side effects.
    if (actor.organizationId !== organizationId) {
      throw new NotFoundException('سازمان یافت نشد')
    }

    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } })
    if (!organization) throw new NotFoundException('سازمان یافت نشد')
    if (organization.deletedAt) throw new ConflictException('این سازمان از قبل غیرفعال شده است')

    const updated = await this.prisma.organization.update({
      where: { id: organizationId },
      data: { deletedAt: new Date() },
    })
    await this.audit.record({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      action: 'organization.soft_deleted',
      entityType: 'organization',
      entityId: updated.id,
      metadata: { reason: reason ?? null },
    })
    this.logger.log(`organization ${updated.id} deactivated by ${actor.id}`)
    return {
      id: updated.id,
      name: updated.name,
      legalName: updated.legalName,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
      deletedAt: updated.deletedAt?.toISOString() ?? null,
    }
  }
}
