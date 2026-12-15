import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import { Pool } from 'pg'
import { PrismaClient } from '../db/prisma.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { env } from './env.js'

/**
 * Thin Prisma wrapper. The PostgreSQL driver adapter is required by Prisma 7
 * because connection URLs now live in prisma.config.ts / the adapter rather
 * than in the schema.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly pool: Pool

  constructor() {
    const pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: env.NODE_ENV === 'test' ? 5 : 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
    super({ adapter: new PrismaPg(pool, { disposeExternalPool: false }) })
    this.pool = pool
    this.pool.on('error', (error) => {
      Logger.error(`Unexpected idle PostgreSQL client error: ${error.message}`)
    })
  }

  async onModuleDestroy(): Promise<void> {
    await this.close()
  }

  /** Explicit shutdown for scripts that construct the client outside Nest. */
  async close(): Promise<void> {
    await this.$disconnect()
    await this.pool.end()
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRawUnsafe('SELECT 1')
      return true
    } catch {
      return false
    }
  }
}
