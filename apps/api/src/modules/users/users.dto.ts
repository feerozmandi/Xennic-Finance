import { IsBoolean, IsEnum, IsInt, IsOptional } from 'class-validator'

const ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'VIEWER']

export class ChangeRoleRequestDto {
  @IsEnum(ROLES, { message: 'نقش مجاز نیست' })
  role!: string
}

export class UpdateUserStatusRequestDto {
  @IsBoolean({ message: 'وضعیت باید درست یا غلط باشد' })
  isActive!: boolean
}

export class PaginationQueryDto {
  @IsOptional()
  @IsInt()
  page?: number

  @IsOptional()
  @IsInt()
  pageSize?: number
}
