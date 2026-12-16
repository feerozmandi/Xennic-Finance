/**
 * Writes the OpenAPI document to apps/web/openapi.json.
 *
 * Run with `npm run openapi:export -w @xennic/api`. The document is committed so
 * the frontend can generate typed API clients without booting a server.
 */
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { NestFactory } from '@nestjs/core'
import { AppModule } from '../app.module.js'
import { buildOpenApiDocument } from '../openapi.js'

async function main(): Promise<void> {
  const application = await NestFactory.create(AppModule, { logger: false })
  const document = buildOpenApiDocument(application)
  const output = resolve(process.cwd(), '../web/openapi.json')
  await writeFile(output, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
  await application.close()
  console.log(`OpenAPI document written to ${output}`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
