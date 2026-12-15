import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common'
import { Response, Request } from 'express'
import { CsrfGuard } from '../../common/guards/csrf.guard.js'
import { Public } from '../../common/decorators/public.decorator.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { AuthService, CSRF_COOKIE, SESSION_COOKIE } from './auth.service.js'
import { LoginRequestDto } from './auth.dto.js'
import { validationPipe } from '../../common/validation.pipe.js'

const COOKIE_BASE = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: (process.env.COOKIE_SECURE ?? 'true') !== 'false',
  path: '/',
}

/**
 * Authentication endpoints.
 *
 * `POST /auth/login` returns the CSRF token in the body (it must also be
 * readable from a cookie by the SPA) and sets the opaque session cookie.
 * `POST /auth/logout` revokes the server-side session.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  @Public()
  async login(
    @Body(validationPipe) dto: LoginRequestDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(dto.email, dto.password)

    this.setSessionCookies(response, result)
    const { token: _token, ...payload } = result
    return payload
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard, CsrfGuard)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const sessionId = (request as Request & { sessionId?: string }).sessionId
    await this.auth.logout(sessionId ?? null)
    response.clearCookie(SESSION_COOKIE, { path: '/' })
    response.clearCookie(CSRF_COOKIE, { path: '/' })
    return undefined
  }

  @Get('session')
  @UseGuards(SessionGuard)
  async session(@Req() request: Request) {
    const user = request.user as { id: string }
    return this.auth.getSessionUser(user.id)
  }

  private setSessionCookies(
    response: Response,
    result: { token: string; csrfToken: string; expiresAt: string },
  ): void {
    const secure = (process.env.COOKIE_SECURE ?? 'true') !== 'false'
    const maxAge = Math.max(1, Math.floor((Date.parse(result.expiresAt) - Date.now()) / 1000))
    response.cookie(SESSION_COOKIE, result.token, {
      ...COOKIE_BASE,
      secure,
      maxAge,
    })
    response.cookie(CSRF_COOKIE, result.csrfToken, {
      httpOnly: false,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge,
    })
  }

  private readSessionToken(request: Request): string | null {
    const header = request.headers.cookie
    if (!header || typeof header !== 'string') return null
    for (const cookie of header.split(';')) {
      const [name, ...rest] = cookie.trim().split('=')
      if (name === SESSION_COOKIE) return rest.join('=') || null
    }
    return null
  }
}
