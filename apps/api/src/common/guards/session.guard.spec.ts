import { describe, expect, it } from 'vitest'
import { UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { SessionGuard } from './session.guard.js'
import { hashToken } from '../../modules/auth/tokens.js'
import { Public } from '../decorators/public.decorator.js'
import type { PrismaService } from '../../config/prisma.service.js'

type SessionRow = {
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

const createContext = (cookie: string | undefined) => {
  const request: Record<string, unknown> = { headers: cookie ? { cookie } : {} }
  return {
    request,
    context: {
      getHandler: () => () => undefined,
      getClass: () => Object,
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    },
  }
}

const buildGuard = (row: SessionRow | null) => {
  const prisma = {
    session: {
      findUnique: async () => row,
    },
  }
  const guard = new SessionGuard(prisma as unknown as PrismaService, new Reflector())
  return guard
}

describe('SessionGuard', () => {
  const future = new Date(Date.now() + 60_000)
  const row: SessionRow = {
    id: 'session-1',
    userId: 'user-1',
    tokenHash: hashToken('raw-token'),
    csrfToken: 'csrf',
    userAgent: null,
    ipAddress: null,
    expiresAt: future,
    user: {
      id: 'user-1',
      organizationId: 'org-1',
      email: 'owner@example.com',
      displayName: 'مالک',
      role: 'OWNER',
      isActive: true,
    },
  }

  it('does not require a session on a route marked public', async () => {
    class PublicHandler {
      @Public()
      probe() {
        return undefined
      }
    }
    const guard = buildGuard(null)
    const context = {
      getHandler: () => PublicHandler.prototype.probe,
      getClass: () => PublicHandler,
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    }
    expect(await guard.canActivate(context as never)).toBe(true)
  })

  it('rejects a request without a session cookie', async () => {
    const noCookie = createContext(undefined)
    await expect(buildGuard(row).canActivate(noCookie.context as never)).rejects.toThrow(
      UnauthorizedException,
    )
  })

  it('rejects an unknown token', async () => {
    await expect(
      buildGuard(null).canActivate(createContext('xennic_session=unknown').context as never),
    ).rejects.toThrow(UnauthorizedException)
  })

  it('rejects an expired session', async () => {
    const expired = { ...row, expiresAt: new Date(Date.now() - 1_000) }
    await expect(
      buildGuard(expired).canActivate(createContext('xennic_session=raw-token').context as never),
    ).rejects.toThrow(UnauthorizedException)
  })

  it('attaches the authenticated user', async () => {
    const guard = buildGuard(row)
    const fixture = createContext('xennic_session=raw-token')
    await expect(guard.canActivate(fixture.context as never)).resolves.toBe(true)
    expect(fixture.request.user).toMatchObject({ id: 'user-1', role: 'OWNER' })
  })

  it('rejects a disabled user', async () => {
    const disabled = { ...row, user: { ...row.user, isActive: false } }
    await expect(
      buildGuard(disabled).canActivate(createContext('xennic_session=raw-token').context as never),
    ).rejects.toThrow(UnauthorizedException)
  })
})
