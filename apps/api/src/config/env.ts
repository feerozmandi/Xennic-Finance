import { config as loadDotenv } from 'dotenv'
import { envSchema, parseBoolean, type Env } from './env.schema.js'

// .env files are loaded explicitly (never implicitly) so that tests can
// control which file is read.
const candidates = ['.env', '.env.local']

for (const candidate of candidates) {
  const result = loadDotenv({ path: candidate })
  if (result.error) {
    // A missing file is normal in production where variables are injected.
    continue
  }
}

const readOptional = (name: string): string | undefined => process.env[name]

const raw = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: process.env.PORT,
  DATABASE_URL: process.env.DATABASE_URL,
  CORS_ORIGINS: process.env.CORS_ORIGINS,
  COOKIE_SECURE: process.env.COOKIE_SECURE,
  SESSION_TTL_HOURS: process.env.SESSION_TTL_HOURS,
  ARGON2_MEMORY_MB: process.env.ARGON2_MEMORY_MB,
  ARGON2_TIME_COST: process.env.ARGON2_TIME_COST,
  ARGON2_PARALLELISM: process.env.ARGON2_PARALLELISM,
  SWAGGER_ENABLED: process.env.SWAGGER_ENABLED,
  LOG_LEVEL: process.env.LOG_LEVEL,
  XENNIC_OWNER_EMAIL: readOptional('XENNIC_OWNER_EMAIL'),
  XENNIC_OWNER_PASSWORD: readOptional('XENNIC_OWNER_PASSWORD'),
  SHADOW_DATABASE_URL: readOptional('SHADOW_DATABASE_URL'),
}

const parsed = envSchema.safeParse({
  ...raw,
  COOKIE_SECURE: parseBoolean(raw.COOKIE_SECURE, raw.NODE_ENV !== 'production'),
  SWAGGER_ENABLED: parseBoolean(raw.SWAGGER_ENABLED, false),
})

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n')
  throw new Error(`Invalid environment configuration:\n${details}`)
}

export const env: Env = parsed.data
export const isProduction = env.NODE_ENV === 'production'
export const isTest = env.NODE_ENV === 'test'
