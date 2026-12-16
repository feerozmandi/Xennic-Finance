import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Request } from 'express'
import { SESSION_COOKIE } from './session.guard.js'
import { PUBLIC_KEY } from '../decorators/public.decorator.js'

const CSRF_COOKIE = 'xennic_csrf'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Double-submit CSRF protection.
 *
 * The CSRF token is issued to a cookie readable by the SPA and must also be
 * sent in the `x-csrf-token` header. An attacker who can write cookies cannot
 * read the victim's cookie, so the header value cannot be forged.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly logger = new Logger(CsrfGuard.name)

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (isPublic) return true

    const request = context.switchToHttp().getRequest<Request>()
    const method = (request.method ?? 'GET').toUpperCase()

    if (!MUTATING_METHODS.has(method)) return true
    if (SAFE_METHODS.has(method)) return true

    const sessionValue = this.readCookie(request, SESSION_COOKIE)
    const csrfCookie = this.readCookie(request, CSRF_COOKIE)
    const headerValue = request.headers['x-csrf-token']

    if (!sessionValue || !csrfCookie || typeof headerValue !== 'string') {
      this.logger.warn(`CSRF check rejected ${method} ${request.url ?? '/'}`)
      throw new UnauthorizedException('کاپچای امنیتی درخواست نامعتبر است')
    }

    if (csrfCookie !== headerValue) {
      this.logger.warn(`CSRF check rejected ${method} ${request.url ?? '/'}`)
      throw new UnauthorizedException('کاپچای امنیتی درخواست نامعتبر است')
    }

    return true
  }

  private readCookie(request: Request, name: string): string | null {
    const header = request.headers.cookie
    if (!header || typeof header !== 'string') return null
    for (const cookie of header.split(';')) {
      const [key, ...rest] = cookie.trim().split('=')
      if (key === name) return rest.join('=') ? decodeURIComponent(rest.join('=')) : null
    }
    return null
  }
}
