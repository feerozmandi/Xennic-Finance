import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common'
import { Role } from '../../db/prisma.js'
import { AuditService } from '../audit/audit.service.js'
import { PrismaService } from '../../config/prisma.service.js'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'

export type UserSummary = {
  id: string
  email: string
  displayName: string
  role: Role
  isActive: boolean
  createdAt: string
}

export type PageQuery = {
  page?: number
  pageSize?: number
}

const DEFAULT_PAGE_SIZE = 25
const MAX_PAGE_SIZE = 100

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, query: PageQuery): Promise<{ items: UserSummary[]; total: number }> {
    const page = Math.max(1, Math.floor(query.page ?? 1))
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? DEFAULT_PAGE_SIZE)))
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId },
        orderBy: [{ displayName: 'asc' }, { createdAt: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where: { organizationId } }),
    ])
    return {
      total,
      items: items.map((user) => this.toSummary(user)),
    }
  }

  async get(organizationId: string, userId: string): Promise<UserSummary> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    })
    if (!user) throw new NotFoundException('کاربر یافت نشد')
    return this.toSummary(user)
  }

  async changeRole(
    actor: AuthenticatedUser,
    targetUserId: string,
    role: Role,
  ): Promise<UserSummary> {
    // Only an OWNER can grant the OWNER role; an ADMIN cannot create a second
    // owner out of thin air.
    if (role === Role.OWNER && actor.role !== Role.OWNER) {
      throw new BadRequestException('ارسال نقش مالک فقط توسط مالک فعلی مجاز است')
    }

    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, organizationId: actor.organizationId },
    })
    if (!target) throw new NotFoundException('کاربر یافت نشد')
    if (target.role === Role.OWNER && role !== Role.OWNER) {
      throw new BadRequestException('نقش مالک را نمی‌توان پایین آورد')
    }
    if (target.id === actor.id && role !== actor.role) {
      throw new BadRequestException('ویرایش نقش خود توسط همان کاربر مجاز نیست')
    }
    if (target.role === role) return this.toSummary(target)

    const updated = await this.prisma.user.update({
      where: { id: target.id },
      data: { role },
    })

    await this.audit.record(
      {
        ...this.audit.fromRequest(actor),
        action: 'user.role.changed',
        entityType: 'User',
        entityId: target.id,
        metadata: { from: target.role, to: role },
      },
      { correlationId: actor.organizationId },
    )
    this.logger.log('Role changed', { event: 'user.role.changed', actorId: actor.id })
    return this.toSummary(updated)
  }

  async setStatus(
    actor: AuthenticatedUser,
    targetUserId: string,
    isActive: boolean,
  ): Promise<UserSummary> {
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, organizationId: actor.organizationId },
    })
    if (!target) throw new NotFoundException('کاربر یافت نشد')
    if (target.id === actor.id && !isActive) {
      throw new BadRequestException('حذف‌کردن سرد خودِ کاربر مجاز نیست')
    }

    const owners = await this.prisma.user.count({
      where: { organizationId: actor.organizationId, role: Role.OWNER, isActive: true },
    })
    if (target.role === Role.OWNER && !isActive && owners <= 1) {
      throw new BadRequestException('حداقل یک مالک فعال باید در سازمان بماند')
    }

    const updated = await this.prisma.user.update({
      where: { id: target.id },
      data: { isActive },
    })

    await this.audit.record({
      ...this.audit.fromRequest(actor),
      action: isActive ? 'user.enabled' : 'user.disabled',
      entityType: 'User',
      entityId: target.id,
      metadata: { isActive },
    })

    return this.toSummary(updated)
  }

  private toSummary = (user: {
    id: string
    email: string
    displayName: string
    role: Role
    isActive: boolean
    createdAt: Date
  }): UserSummary => ({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
  })
}
