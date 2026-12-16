import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import { Role } from '../../db/prisma.js'
import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { PrismaService } from '../../config/prisma.service.js'
import { dummyPasswordHash, verifyPassword } from './passwords.js'
import { generateToken, hashToken } from './tokens.js'

export type SessionResult = {
  /** Raw opaque token; only the digest is persisted. */
  token: string
  user: {
    id: string
    organizationId: string
    email: string
    displayName: string
    role: Role
  }
  csrfToken: string
  expiresAt: string
}

/**
 * Credential verification and server-side session lifecycle.
 *
 * The service never stores or logs the raw session token: only the digest goes
 * to the database and the raw value is handed to the cookie writer.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name)

  constructor(private readonly prisma: PrismaService) {}

  async login(email: string, password: string): Promise<SessionResult> {
    const normalizedEmail = email.trim().toLowerCase()
    const user = await this.prisma.user.findFirst({
      where: { email: normalizedEmail },
      include: { organization: true },
    })

    if (!user || !user.isActive) {
      // Constant-ish behaviour: no user enumeration, no timing shortcut.
      await verifyPassword(await dummyPasswordHash(), password)
      throw new UnauthorizedException('ایمیل یا پسورد اشتباه است')
    }

    const valid = await verifyPassword(user.passwordHash, password)
    if (!valid) {
      this.logger.warn(`Failed login attempt for ${user.email}`)
      throw new UnauthorizedException('ایمیل یا پسورد اشتباه است')
    }

    const rawToken = generateToken()
    const csrfToken = generateToken(32)
    const ttlHours = env.SESSION_TTL_HOURS
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000)

    await this.prisma.session.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        tokenHash: hashToken(rawToken),
        csrfToken,
        userAgent: null,
        ipAddress: null,
        expiresAt,
      },
    })

    this.logger.log(`Session issued for ${user.email}`, {
      event: 'auth.login.success',
      userId: user.id,
      organizationId: user.organizationId,
    })

    return {
      token: rawToken,
      user: {
        id: user.id,
        organizationId: user.organizationId,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      },
      csrfToken,
      expiresAt: expiresAt.toISOString(),
    }
  }

  async logout(sessionId: string | null): Promise<void> {
    if (!sessionId) return
    await this.prisma.session.deleteMany({ where: { id: sessionId } })
    this.logger.log('Session revoked', { event: 'auth.logout' })
  }

  async revokeAllForUser(userId: string): Promise<number> {
    const result = await this.prisma.session.deleteMany({ where: { userId } })
    return result.count
  }

  async getSessionUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        organizationId: true,
        email: true,
        displayName: true,
        role: true,
        isActive: true,
      },
    })
    if (!user) throw new NotFoundException('کاربر یافت نشد')
    return user
  }

}

export const SESSION_COOKIE = 'xennic_session'
export const CSRF_COOKIE = 'xennic_csrf'

export const roleRank: Record<Role, number> = {
  VIEWER: 0,
  ACCOUNTANT: 1,
  ADMIN: 2,
  OWNER: 3,
}

export const isAtLeast = (role: Role, minimum: Role): boolean => roleRank[role] >= roleRank[minimum]
