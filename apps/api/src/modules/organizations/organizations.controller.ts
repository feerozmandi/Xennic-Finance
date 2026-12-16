import { Body, Controller, Delete, Param, Req, UseGuards } from '@nestjs/common'
import { Request } from 'express'
import { Role } from '../../db/prisma.js'
import { Roles } from '../../common/decorators/roles.decorator.js'
import { RolesGuard } from '../../common/guards/roles.guard.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { validationPipe } from '../../common/validation.pipe.js'
import { SoftDeleteOrganizationDto } from './organizations.dto.js'
import { OrganizationsService } from './organizations.service.js'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'

@Controller('organizations')
@UseGuards(SessionGuard, RolesGuard)
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  /**
   * Deactivates an organization. Only the owner may do this; financial records
   * are retained and journal endpoints keep serving their history.
   */
  @Delete(':id')
  @Roles(Role.OWNER)
  softDelete(
    @Req() request: Request,
    @Param('id') id: string,
    @Body(validationPipe) dto: SoftDeleteOrganizationDto,
  ): Promise<unknown> {
    return this.organizations.softDelete(this.currentUser(request), id, dto?.reason)
  }

  private currentUser(request: Request): AuthenticatedUser {
    return request.user as AuthenticatedUser
  }
}
