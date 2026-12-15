import { bootstrapApplication } from './app/bootstrap.js'
import { env } from './config/env.js'

async function bootstrap(): Promise<void> {
  const application = await bootstrapApplication({ swagger: true })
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
