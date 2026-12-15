import { describe, expect, it } from 'vitest'
import { ForbiddenException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Role } from '../../db/prisma.js'
import { Roles } from '../decorators/roles.decorator.js'
import { RolesGuard } from './roles.guard.js'

class Handler {
  @Roles(Role.ADMIN, Role.OWNER)
  list() {}
}

const createContext = (user?: Record<string, unknown>) => ({
  getHandler: () => Handler.prototype.list,
  getClass: () => Handler,
  switchToHttp: () => ({ getRequest: () => ({ user }) }),
})

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector())

  it('allows an explicitly permitted role', () => {
    expect(guard.canActivate(createContext({ role: Role.ADMIN }) as never)).toBe(true)
  })

  it('treats OWNER as a superuser', () => {
    expect(guard.canActivate(createContext({ role: Role.OWNER }) as never)).toBe(true)
  })

  it('rejects a lower privileged role', () => {
    expect(() => guard.canActivate(createContext({ role: Role.VIEWER }) as never)).toThrow(ForbiddenException)
  })

  it('rejects unauthenticated requests', () => {
    expect(() => guard.canActivate(createContext(undefined) as never)).toThrow(ForbiddenException)
  })
})
