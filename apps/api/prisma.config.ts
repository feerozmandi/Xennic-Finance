import { defineConfig } from 'prisma/config'

/**
 * Prisma 7 keeps connection URLs outside the schema so that the schema remains
 * portable between environments. Values are resolved from environment
 * variables at run time and are never committed.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
})
