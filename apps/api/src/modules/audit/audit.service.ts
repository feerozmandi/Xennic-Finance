import { Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../../config/prisma.service.js'
import { randomUUID } from 'node:crypto'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'

export type AuditActor = {
  organizationId: string
  actorUserId?: string | null
}

export type AuditRecord = AuditActor & {
  action: string
  entityType?: string | null
  entityId?: string | null
  metadata?: Record<string, unknown> | null
}

/**
 * Append-only audit trail.
 *
 * Writes are best-effort at the request level: an audit failure must not roll
 * back an already committed business change, but it is always logged with the
 * correlation id so gaps are detectable.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name)

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditRecord, context?: { correlationId?: string }): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          id: randomUUID(),
          organizationId: input.organizationId,
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          metadata: (input.metadata ?? {}) as never,
        },
      })
    } catch (error) {
      this.logger.error(
        `Audit write failed for action ${input.action}`,
        error instanceof Error ? error.message : String(error),
        { event: 'audit.write.failed', correlationId: context?.correlationId },
      )
    }
  }

  fromRequest(user: AuthenticatedUser): AuditActor {
    return {
      organizationId: user.organizationId,
      actorUserId: user.id,
    }
  }
}
