import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common'
import { Request } from 'express'
import { Role } from '../../db/prisma.js'
import { Roles } from '../../common/decorators/roles.decorator.js'
import { RolesGuard } from '../../common/guards/roles.guard.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { validationPipe } from '../../common/validation.pipe.js'
import { ChangeRoleRequestDto, UpdateUserStatusRequestDto } from './users.dto.js'
import { UsersService } from './users.service.js'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'

@Controller('users')
@UseGuards(SessionGuard, RolesGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Roles(Role.ADMIN, Role.OWNER)
  list(@Req() request: Request, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.users.list(this.currentUser(request).organizationId, {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    })
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.OWNER)
  get(@Req() request: Request, @Param('id') id: string) {
    return this.users.get(this.currentUser(request).organizationId, id)
  }

  @Patch(':id/role')
  @Roles(Role.ADMIN, Role.OWNER)
  changeRole(@Req() request: Request, @Param('id') id: string, @Body(validationPipe) dto: ChangeRoleRequestDto) {
    return this.users.changeRole(this.currentUser(request), id, dto.role as Role)
  }

  @Patch(':id/status')
  @Roles(Role.ADMIN, Role.OWNER)
  setStatus(@Req() request: Request, @Param('id') id: string, @Body(validationPipe) dto: UpdateUserStatusRequestDto) {
    return this.users.setStatus(this.currentUser(request), id, dto.isActive)
  }

  private currentUser(request: Request): AuthenticatedUser {
    return request.user as AuthenticatedUser
  }
}
