import { Injectable, NestMiddleware } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { Request, Response, NextFunction } from 'express'
import { correlationStorage } from '../config/logger.js'

const HEADER = 'x-correlation-id'
const MAX_LENGTH = 128

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const supplied = request.get(HEADER)
    const correlationId =
      typeof supplied === 'string' && supplied.length > 0 && supplied.length <= MAX_LENGTH
        ? supplied
        : randomUUID()

    response.setHeader(HEADER, correlationId)
    response.setHeader('x-request-id', correlationId)

    correlationStorage.run({ correlationId }, () => next())
  }
}
