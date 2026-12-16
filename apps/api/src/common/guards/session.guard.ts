
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common'
import { PrismaService } from '../../config/prisma.service.js'
import { Reflector } from '@nestjs/core'
import { Request } from 'express'
import { hashToken } from '../../modules/auth/tokens.js'
import { Role } from '../../db/prisma.js'
import type { AuthenticatedUser } from './roles.guard.js'
import { PUBLIC_KEY } from '../decorators/public.decorator.js'

type RequestWithUser = Request & { user?: AuthenticatedUser; sessionId?: string }

export const SESSION_COOKIE = 'xennic_session'
const MAX_COOKIE = 4096

type SessionRecord = {
  id: string
  userId: string
  tokenHash: string
  csrfToken: string
  userAgent: string | null
  ipAddress: string | null
  expiresAt: Date
  user: {
    id: string
    organizationId: string
    email: string
    displayName: string
    role: string
    isActive: boolean
  }
}

/**
 * Server-side session authentication.
 *
 * The cookie carries an opaque random token; only a SHA-256 digest is stored.
 * A stolen database dump therefore cannot be replayed as a session.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  private readonly logger = new Logger(SessionGuard.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (isPublic) return true

    const request = context.switchToHttp().getRequest<Request>()
    const rawSession = this.readCookie(request)
    if (!rawSession) {
      throw new UnauthorizedException('نیاز به ورود دارید')
    }

    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(rawSession) },
      include: { user: true },
    }) as SessionRecord | null

    if (!session || session.expiresAt.getTime() <= Date.now()) {
      this.logger.warn('Session rejected: unknown or expired')
      throw new UnauthorizedException('نشست ورود نامعتبر است')
    }

    if (!session.user.isActive) {
      this.logger.warn('Session rejected: user disabled')
      throw new UnauthorizedException('حساب کاربری غیرفعال است')
    }

    ;(request as Request & { sessionId?: string }).sessionId = session.id
    ;(request as RequestWithUser).user = {
      id: session.user.id,
      organizationId: session.user.organizationId,
      email: session.user.email,
      displayName: session.user.displayName,
      role: session.user.role as Role,
    } satisfies AuthenticatedUser

    return true
  }

  private readCookie(request: Request): string | null {
    const header = request.headers.cookie
    if (!header || typeof header !== 'string') return null
    const cookies = header.split(';').slice(0, MAX_COOKIE)
    for (const cookie of cookies) {
      const [name, ...rest] = cookie.trim().split('=')
      if (name === SESSION_COOKIE) {
        const value = rest.join('=')
        return value ? decodeURIComponent(value) : null
      }
    }
    return null
  }
}
