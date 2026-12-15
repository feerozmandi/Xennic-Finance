import { describe, expect, it } from 'vitest'
import { UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { CsrfGuard } from './csrf.guard.js'
import { Public } from '../decorators/public.decorator.js'

const createContext = (method: string, headers: Record<string, string>) => ({
  getHandler: () => () => undefined,
  getClass: () => Object,
  switchToHttp: () => ({ getRequest: () => ({ method, headers }) }),
})

const guard = new CsrfGuard(new Reflector())

describe('CsrfGuard', () => {
  it('ignores safe methods', () => {
    expect(guard.canActivate(createContext('GET', {}) as never)).toBe(true)
    expect(guard.canActivate(createContext('HEAD', {}) as never)).toBe(true)
  })

  it('ignores a public route', () => {
    class PublicHandler {
      @Public()
      probe() {
        return undefined
      }
    }
    const context = {
      getHandler: () => PublicHandler.prototype.probe,
      getClass: () => PublicHandler,
      switchToHttp: () => ({ getRequest: () => ({ method: 'POST', headers: {} }) }),
    }
    expect(guard.canActivate(context as never)).toBe(true)
  })

  it('requires the header on state-changing methods', () => {
    expect(() => guard.canActivate(createContext('POST', {}) as never)).toThrow(UnauthorizedException)
  })

  it('requires the header token to match the cookie', () => {
    const headers = { cookie: 'xennic_session=abc; xennic_csrf=cookie-value' }
    expect(() => guard.canActivate(createContext('POST', headers) as never)).toThrow(UnauthorizedException)
    expect(
      guard.canActivate(createContext('POST', {
        ...headers,
        'x-csrf-token': 'cookie-value',
      }) as never),
    ).toBe(true)
  })

  it('rejects a mismatched header token', () => {
    expect(() =>
      guard.canActivate(createContext('PATCH', {
        cookie: 'xennic_session=abc; xennic_csrf=cookie-value',
        'x-csrf-token': 'forged-value',
      }) as never),
    ).toThrow(UnauthorizedException)
  })
})
