import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common'
import { Request } from 'express'
import { Role } from '../../db/prisma.js'
import { Roles } from '../../common/decorators/roles.decorator.js'
import { RolesGuard } from '../../common/guards/roles.guard.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { validationPipe } from '../../common/validation.pipe.js'
import {
  CreateJournalEntryDto,
  UpdateJournalEntryDto,
  VersionedActionDto,
} from './journal.dto.js'
import { JournalEntryValidationError } from '../../accounting/journal.js'
import { JournalService } from './journal.service.js'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'

@Controller('journal')
@UseGuards(SessionGuard, RolesGuard)
export class JournalController {
  constructor(private readonly journal: JournalService) {}

  @Post()
  @Roles(Role.ACCOUNTANT, Role.ADMIN, Role.OWNER)
  create(
    @Req() request: Request,
    @Body(validationPipe) dto: CreateJournalEntryDto,
  ): Promise<{ entry: unknown; replayed: boolean }> {
    return this.guardPayload(this.journal.create(this.currentUser(request), dto))
  }

  @Get()
  @Roles(Role.VIEWER, Role.ACCOUNTANT, Role.ADMIN, Role.OWNER)
  list(
    @Req() request: Request,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ items: unknown[]; total: number }> {
    return this.journal.list(this.currentUser(request), {
      page: page === undefined ? undefined : Number(page),
      pageSize: pageSize === undefined ? undefined : Number(pageSize),
    })
  }

  @Get(':id')
  @Roles(Role.VIEWER, Role.ACCOUNTANT, Role.ADMIN, Role.OWNER)
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.journal.get(this.currentUser(request), id)
  }

  @Patch(':id')
  @Roles(Role.ACCOUNTANT, Role.ADMIN, Role.OWNER)
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body(validationPipe) dto: UpdateJournalEntryDto,
  ): Promise<unknown> {
    return this.guardPayload(this.journal.update(this.currentUser(request), id, dto))
  }

  @Delete(':id')
  @Roles(Role.ACCOUNTANT, Role.ADMIN, Role.OWNER)
  softDelete(
    @Req() request: Request,
    @Param('id') id: string,
    @Body(validationPipe) dto: VersionedActionDto,
  ): Promise<unknown> {
    return this.journal.softDelete(this.currentUser(request), id, dto.version)
  }

  @Post(':id/restore')
  @Roles(Role.ACCOUNTANT, Role.ADMIN, Role.OWNER)
  restore(
    @Req() request: Request,
    @Param('id') id: string,
    @Body(validationPipe) dto: VersionedActionDto,
  ): Promise<unknown> {
    return this.journal.restore(this.currentUser(request), id, dto)
  }

  /** Turns domain validation failures into a 400 instead of a generic 500. */
  private guardPayload(operation: Promise<unknown>): Promise<unknown> {
    return operation.catch((error: unknown) => {
      if (error instanceof JournalEntryValidationError) {
        throw new BadRequestException(error.message)
      }
      throw error
    })
  }

  private currentUser(request: Request): AuthenticatedUser {
    return request.user as AuthenticatedUser
  }
}
