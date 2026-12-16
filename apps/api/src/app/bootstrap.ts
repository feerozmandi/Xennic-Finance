import { VersioningType, type INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import cookieParser from 'cookie-parser'
import { NextFunction, Request, Response } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { AppModule } from '../app.module.js'
import { env, isProduction } from '../config/env.js'
import { StructuredLogger } from '../config/logger.js'
import { CorrelationIdMiddleware } from '../common/correlation.middleware.js'
import { CORS_OPTIONS } from '../common/cors.js'

export type BootstrapOptions = {
  /** Disable Nest's default logger (used by tests). */
  quiet?: boolean
  /** Install Swagger UI when `SWAGGER_ENABLED` is set (used by the server). */
  swagger?: boolean
}

/**
 * Single bootstrap path for the real server and for integration tests.
 *
 * Keeping middleware, global prefix and URI versioning in one place prevents
 * test-only route drift: a test that talks to `/api/v1/...` exercises exactly
 * the routing configuration production uses.
 */
export async function bootstrapApplication(options: BootstrapOptions = {}): Promise<INestApplication> {
  const application = await NestFactory.create(
    AppModule,
    options.quiet
      ? { logger: false }
      : { logger: new StructuredLogger(env.LOG_LEVEL as 'debug' | 'log' | 'warn' | 'error') },
  )

  application.use(cors(CORS_OPTIONS))
  application.use(cookieParser())
  application.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: isProduction ? { maxAge: 31_536_000, includeSubDomains: true, preload: false } : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  )

  const correlationMiddleware = new CorrelationIdMiddleware()
  application.use((request: Request, response: Response, next: NextFunction) => {
    correlationMiddleware.use(request, response, next)
  })

  application.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })
  application.setGlobalPrefix('api')

  if (options.swagger && env.SWAGGER_ENABLED) {
    const document = SwaggerModule.createDocument(
      application,
      new DocumentBuilder()
        .setTitle('Xennic Finance API')
        .setDescription('پایهٔ فنی فاز ۱ — حسابداری و قراردادهای فارسی')
        .setVersion('0.1.0')
        .addCookieAuth('xennic_session')
        .addSecurityRequirements('cookie')
        .build(),
    )
    SwaggerModule.setup('docs', application, document)
  }

  return application
}
