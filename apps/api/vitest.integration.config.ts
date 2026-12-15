import { defineConfig } from 'vitest/config'

/**
 * Integration tests require a real PostgreSQL instance. They are not part of
 * `npm test`; run them with `npm run test:integration` after
 * `docker compose up -d postgres` and `prisma migrate deploy`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.e2e.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
})
