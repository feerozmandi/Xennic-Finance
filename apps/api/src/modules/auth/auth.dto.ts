import { IsBoolean, IsEmail, IsEnum, IsOptional, IsString, Length } from 'class-validator'

export class LoginRequestDto {
  @IsEmail({}, { message: 'ایمیل واردشده معتبر نیست' })
  @IsString()
  email!: string

  @IsString()
  @Length(1, 512)
  password!: string
}

export class LogoutRequestDto {
  /** Optional explicit confirmation; never required. */
  @IsOptional()
  @IsBoolean()
  revokeAll?: boolean
}

const ROLE_VALUES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'VIEWER']

export class ChangeRoleRequestDto {
  @IsEnum(ROLE_VALUES, { message: 'نقش مجاز نیست' })
  role!: string
}

export class UpdateUserStatusRequestDto {
  @IsBoolean({ message: 'وضعیت باید درست یا غلط باشد' })
  isActive!: boolean
}
