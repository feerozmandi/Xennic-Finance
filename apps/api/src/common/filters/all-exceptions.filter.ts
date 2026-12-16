import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common'
import { PrismaClientKnownRequestError, PrismaClientValidationError } from '../../db/prisma.js'
import { Response } from 'express'
import { correlationStorage } from '../../config/logger.js'

type ErrorBody = {
  statusCode: number
  message: string
  details?: unknown
  correlationId?: string
}

/**
 * One error contract for every endpoint.
 *
 * - `HttpException` keeps its status and message.
 * - Prisma uniqueness violations become 409, missing records 404.
 * - Anything unexpected becomes a 500 with a correlation id; the raw driver
 *   error is only written to the structured log, never to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp()
    const response = context.getResponse<Response>()
    const request = context.getRequest<{ method?: string; url?: string }>()

    const correlationId = correlationStorage.getStore()?.correlationId
    const body = this.toBody(exception)

    if (body.statusCode >= 500) {
      this.logger.error(
        `Unhandled error on ${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : undefined,
      )
    }

    const payload: ErrorBody = {
      statusCode: body.statusCode,
      message: body.message,
    }
    if (body.details !== undefined) payload.details = body.details
    if (correlationId) payload.correlationId = correlationId

    response.status(body.statusCode)
    response.setHeader('content-type', 'application/json; charset=utf-8')
    response.json(payload)
  }

  private toBody(exception: unknown): { statusCode: number; message: string; details?: unknown } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const response = exception.getResponse()
      if (typeof response === 'object' && response !== null && 'message' in response) {
        const typed = response as { message: unknown; details?: unknown }
        return {
          statusCode: status,
          message: this.persianMessage(typed.message),
          details: typed.details,
        }
      }
      return { statusCode: status, message: this.persianMessage(response) }
    }

    if (exception instanceof PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return { statusCode: HttpStatus.CONFLICT, message: 'این مقدار در سیستم تکراری است' }
      }
      if (exception.code === 'P2025') {
        return { statusCode: HttpStatus.NOT_FOUND, message: 'گزارش موردنظر یافت نشد' }
      }
    }

    if (exception instanceof PrismaClientValidationError) {
      return { statusCode: HttpStatus.BAD_REQUEST, message: 'دادهٔ واردشده برای پایگاه داده معتبر نیست' }
    }

    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'خطای غیرمنتظره در سیستم رخ داد' }
  }

  private persianMessage(value: unknown): string {
    if (typeof value === 'string' && value.length > 0) {
      return value
    }
    return 'درخواست نامعتبر است'
  }
}
