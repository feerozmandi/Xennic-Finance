import { describe, expect, it } from 'vitest'
import { ServiceUnavailableException } from '@nestjs/common'
import { HealthController } from './health.controller.js'
import type { PrismaService } from '../../config/prisma.service.js'

const buildController = (healthy: boolean) =>
  new HealthController({ isHealthy: async () => healthy } as unknown as PrismaService)

describe('HealthController', () => {
  it('always reports liveness', async () => {
    const result = buildController(false).live()
    expect(result.status).toBe('ok')
  })

  it('reports readiness when the database answers', async () => {
    const result = await buildController(true).ready()
    expect(result.checks.database).toBe('ok')
  })

  it('fails readiness while the database is unreachable', async () => {
    await expect(buildController(false).ready()).rejects.toThrow(ServiceUnavailableException)
  })

  it('reports degraded overall status', async () => {
    const result = await buildController(false).overall()
    expect(result.status).toBe('degraded')
  })
})
