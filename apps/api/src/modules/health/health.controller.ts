import { Controller, Get, HttpCode, HttpStatus, ServiceUnavailableException } from '@nestjs/common'
import { Public } from '../../common/decorators/public.decorator.js'
import { PrismaService } from '../../config/prisma.service.js'

/**
 * Liveness and readiness are deliberately separate endpoints.
 *
 * Liveness answers "is the process running?" and must never fail because of a
 * dependency. Readiness answers "can this process serve traffic?" and fails
 * while the database is unreachable, which lets an orchestrator remove an
 * instance from rotation without restarting it.
 */
@Controller('health')
@Public()
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  @HttpCode(HttpStatus.OK)
  live() {
    return { status: 'ok', timestamp: new Date().toISOString() }
  }

  @Get('ready')
  async ready() {
    const database = await this.prisma.isHealthy()
    if (!database) {
      throw new ServiceUnavailableException('پایگاه داده در دسترس نیست')
    }
    return { status: 'ok', checks: { database: 'ok' }, timestamp: new Date().toISOString() }
  }

  @Get()
  async overall() {
    const database = await this.prisma.isHealthy()
    return {
      status: database ? 'ok' : 'degraded',
      checks: { database: database ? 'ok' : 'unavailable' },
      timestamp: new Date().toISOString(),
    }
  }
}
