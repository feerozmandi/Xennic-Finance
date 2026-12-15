import { Global, Module } from '@nestjs/common'
import { PrismaService } from './prisma.service.js'

/**
 * Available application-wide: every repository, guard and script that needs
 * the database receives the same pooled client.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
