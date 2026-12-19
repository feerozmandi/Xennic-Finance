import { IsOptional, IsString, MaxLength } from 'class-validator'

export class SoftDeleteOrganizationDto {
  /** Optional audit note; it is never stored in a financial record. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}
