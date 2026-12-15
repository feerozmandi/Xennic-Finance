import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Role } from '../../db/prisma.js'
import { ROLES_KEY, type RoleValue } from '../decorators/roles.decorator.js'

export type AuthenticatedUser = {
  id: string
  organizationId: string
  email: string
  displayName: string
  role: Role
}

/**
 * Denies access when the caller's role is not listed on the route.
 *
 * The OWNER role is a platform-level superuser: it passes every role check,
 * while ADMIN cannot modify an OWNER (enforced in the service layer).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name)

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RoleValue[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (!required || required.length === 0) return true

    const request = context.switchToHttp().getRequest()
    const user = request.user as AuthenticatedUser | undefined
    if (!user) {
      this.logger.warn('Role check rejected a request without a user')
      throw new ForbiddenException('دسترسی به این گزارش مجاز نیست')
    }

    const allowed = required.includes(user.role as RoleValue) || user.role === Role.OWNER
    if (!allowed) {
      this.logger.warn(
        `Role ${user.role} denied on ${context.getHandler().name}`,
      )
      throw new ForbiddenException('دسترسی به این گزارش مجاز نیست')
    }
    return true
  }
}
