import { defineConfig } from 'vitest/config'

/**
 * Integration tests require a real PostgreSQL instance. They are not part of
 * `npm test`; run them with `npm run test:integration` after
 * `docker compose -f docker-compose.test.yml up -d postgres` and
 * `prisma migrate deploy`.
 *
 * A single worker keeps the suites deterministic: both files create their own
 * organization and clean it up afterwards.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.e2e.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    maxWorkers: 1,
    fileParallelism: false,
  },
})
