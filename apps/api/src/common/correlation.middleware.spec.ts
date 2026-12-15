import { describe, expect, it } from 'vitest'
import { CorrelationIdMiddleware } from './correlation.middleware.js'
import { correlationStorage } from '../config/logger.js'

const createResponse = () => {
  const headers: Record<string, string> = {}
  return {
    headers,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value
    },
  }
}

const run = async (
  middleware: CorrelationIdMiddleware,
  headers: Record<string, string> = {},
): Promise<{ headers: Record<string, string>; correlationId: string | undefined }> => {
  const response = createResponse()
  let correlationId: string | undefined
  const request = {
    headers,
    get(name: string) {
      const value = headers[name.toLowerCase()]
      return Array.isArray(value) ? value.join(', ') : value
    },
  }
  const next = () => {
    correlationId = correlationStorage.getStore()?.correlationId
  }
  middleware.use(request as never, response as never, next)
  return { headers: response.headers, correlationId }
}

describe('CorrelationIdMiddleware', () => {
  const middleware = new CorrelationIdMiddleware()

  it('creates a correlation id and exposes it to the logger context', async () => {
    const result = await run(middleware)
    expect(result.correlationId).toBeTruthy()
    expect(result.headers['x-correlation-id']).toBe(result.correlationId)
    expect(result.headers['x-request-id']).toBe(result.correlationId)
  })

  it('reuses a valid incoming correlation id', async () => {
    const result = await run(middleware, { 'x-correlation-id': 'trace-abc-123' })
    expect(result.correlationId).toBe('trace-abc-123')
  })

  it('replaces an oversized or empty incoming value', async () => {
    const oversized = await run(middleware, { 'x-correlation-id': 'x'.repeat(500) })
    expect(oversized.correlationId).not.toBe('x'.repeat(500))

    const empty = await run(middleware, { 'x-correlation-id': '' })
    expect(empty.correlationId).toBeTruthy()
  })
})
