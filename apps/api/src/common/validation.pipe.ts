import { BadRequestException, ValidationPipe } from '@nestjs/common'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'

/**
 * Validation pipe with Persian messages and explicit forbidden-field
 * rejection. `whitelist` strips unknown properties; `forbidNonWhitelisted`
 * turns them into 400 responses instead of silently dropping them.
 */
export const validationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
  exceptionFactory: (errors) => {
    const messages = errors.flatMap((error) =>
      Object.values(error.constraints ?? {}).map((message) => String(message)),
    )
    return new BadRequestException(
      messages.length > 0
        ? { message: 'دریافت‌شدهٔ درخواست نامعتبر است', details: messages }
        : { message: 'دریافت‌شدهٔ درخواست نامعتبر است' },
    )
  },
})

export interface ValidatedDto<T> {
  readonly __brand: 'ValidatedDto'
  readonly value: T
}

/** Runtime guard helper used by controllers that validate DTOs explicitly. */
export const validateDto = async <T>(instance: T): Promise<ValidatedDto<T>> => {
  const errors = await validate(instance as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
  })
  if (errors.length > 0) {
    throw new BadRequestException({
      message: 'دریافت‌شدهٔ درخواست نامعتبر است',
      details: errors.flatMap((error) =>
        Object.values(error.constraints ?? {}).map((message) => String(message)),
      ),
    })
  }
  return { __brand: 'ValidatedDto', value: instance }
}

export const plainTo = <T>(cls: new () => T, payload: unknown): T =>
  plainToInstance(cls, payload as object, {
    enableImplicitConversion: true,
    excludeExtraneousValues: true,
  })
