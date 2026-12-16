import { Type } from 'class-transformer'
import { ArrayMinSize, IsArray, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator'

const LINE_SIDES = ['DEBIT', 'CREDIT']

export class JournalLineDto {
  @IsString()
  @IsNotEmpty()
  accountId!: string

  @IsEnum(LINE_SIDES, { message: 'سمت خط دفتر نامعتبر است' })
  side!: 'DEBIT' | 'CREDIT'

  @IsString()
  @IsNotEmpty()
  amountMinor!: string

  @IsOptional()
  @IsString()
  @MaxLength(250)
  memo?: string
}

export class CreateJournalEntryDto {
  @IsString()
  @IsNotEmpty()
  entryDate!: string

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => JournalLineDto)
  lines!: JournalLineDto[]
}

export class UpdateJournalEntryDto {
  /** Expected current version; a mismatch must fail with 409. */
  @IsInt()
  version!: number

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalLineDto)
  lines?: JournalLineDto[]
}

export class VersionedActionDto {
  @IsInt()
  version!: number
}
