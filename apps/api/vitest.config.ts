import { defineConfig } from 'vitest/config'

/**
 * Unit tests run against a placeholder connection string: they never open a
 * socket because every database call is mocked. `NODE_ENV=test` keeps the
 * production-only behaviours (secure cookies, swagger) disabled.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL:
        'postgresql://xennic_test:xennic_test_password@localhost:5432/xennic_finance_test?schema=public',
    },
  },
})
