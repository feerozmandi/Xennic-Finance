import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import type { INestApplication } from '@nestjs/common'

/**
 * Builds the OpenAPI document without starting a listener, so the spec can be
 * exported at build time and consumed by the web client's typed API layer.
 */
export const buildOpenApiDocument = (application: INestApplication) => {
  const config = new DocumentBuilder()
    .setTitle('Xennic Finance API')
    .setDescription('پایهٔ فنی فاز ۱ — حسابداری و قراردادهای فارسی')
    .setVersion('0.1.0')
    .addCookieAuth('xennic_session')
    .addSecurityRequirements('cookie')
    .build()

  const document = SwaggerModule.createDocument(application, config, {
    operationIdFactory: (_controllerKey, methodKey) => `${methodKey}`,
  })
  // Nest does not emit the global prefix in the document; the SPA client uses
  // this server entry to resolve relative /api/v1 paths.
  return { ...document, servers: [{ url: '/api/v1', description: 'همین میزبان، زیر مسیر /api/v1' }] }
}
