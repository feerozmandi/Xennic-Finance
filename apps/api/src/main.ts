import { NestFactory } from '@nestjs/core'
import { VersioningType } from '@nestjs/common'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import cookieParser from 'cookie-parser'
import { NextFunction, Request, Response } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { AppModule } from './app.module.js'
import { env, isProduction } from './config/env.js'
import { StructuredLogger } from './config/logger.js'
import { CorrelationIdMiddleware } from './common/correlation.middleware.js'
import { CORS_OPTIONS } from './common/cors.js'

async function bootstrap(): Promise<void> {
  const application = await NestFactory.create(AppModule, {
    logger: new StructuredLogger(env.LOG_LEVEL as 'debug' | 'log' | 'warn' | 'error'),
  })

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

  if (env.SWAGGER_ENABLED) {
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

  await application.listen(env.PORT)
  console.log(JSON.stringify({ event: 'app.started', port: env.PORT, environment: env.NODE_ENV }))
}

bootstrap().catch((error) => {
  console.error(JSON.stringify({
    event: 'app.startup.failed',
    message: error instanceof Error ? error.message : String(error),
  }))
  process.exitCode = 1
})
