import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js'
import { CsrfGuard } from './common/guards/csrf.guard.js'
import { RolesGuard } from './common/guards/roles.guard.js'
import { SessionGuard } from './common/guards/session.guard.js'
import { validationPipe } from './common/validation.pipe.js'
import { HealthModule } from './modules/health/health.module.js'
import { AuthModule } from './modules/auth/auth.module.js'
import { UsersModule } from './modules/users/users.module.js'
import { JournalModule } from './modules/journal/journal.module.js'
import { OrganizationsModule } from './modules/organizations/organizations.module.js'

@Module({
  imports: [
    HealthModule,
    AuthModule,
    UsersModule,
    JournalModule,
    OrganizationsModule,
  ],
  providers: [
    { provide: APP_PIPE, useValue: validationPipe },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
