import { z } from 'zod'

/**
 * Single source of truth for environment validation.
 *
 * Every value the API relies on is declared here. Startup fails fast with a
 * readable error instead of failing later during a request, and secrets are
 * never logged (the schema deliberately contains no secret values).
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)),
  COOKIE_SECURE: z.coerce.boolean().default(true),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  ARGON2_MEMORY_MB: z.coerce.number().int().min(4).max(128).default(19),
  ARGON2_TIME_COST: z.coerce.number().int().min(1).max(10).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(16).default(1),
  SWAGGER_ENABLED: z.coerce.boolean().default(false),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  XENNIC_OWNER_EMAIL: z.string().email().optional(),
  XENNIC_OWNER_PASSWORD: z.string().min(12).optional(),
  SHADOW_DATABASE_URL: z.string().min(1).optional(),
})

export type Env = z.infer<typeof envSchema>

export const parseBoolean = (value: string | boolean | undefined, fallback: boolean): boolean => {
  if (typeof value === 'boolean') return value
  if (value === undefined) return fallback
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
}
