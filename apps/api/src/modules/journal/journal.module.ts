import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { JournalController } from './journal.controller.js'
import { JournalService } from './journal.service.js'

@Module({
  imports: [AuditModule],
  controllers: [JournalController],
  providers: [JournalService],
})
export class JournalModule {}
