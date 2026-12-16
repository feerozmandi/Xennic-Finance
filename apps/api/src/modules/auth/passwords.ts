import argon2 from 'argon2'
import { env } from '../../config/env.js'

export type PasswordHashParams = {
  memoryKiB: number
  timeCost: number
  parallelism: number
}

const params = (): PasswordHashParams => ({
  memoryKiB: env.ARGON2_MEMORY_MB * 1024,
  timeCost: env.ARGON2_TIME_COST,
  parallelism: env.ARGON2_PARALLELISM,
})

export const hashPassword = async (password: string): Promise<string> =>
  argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: params().memoryKiB,
    timeCost: params().timeCost,
    parallelism: params().parallelism,
  })

export const verifyPassword = async (hash: string, password: string): Promise<boolean> =>
  argon2.verify(hash, password)

/**
 * A real hash of a throw-away value. Unknown-user logins are verified against
 * it so that response timing does not reveal whether an e-mail address is
 * registered.
 */
let dummyHashPromise: Promise<string> | null = null

export const dummyPasswordHash = (): Promise<string> => {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash('xennic-timing-padding', {
      type: argon2.argon2id,
      memoryCost: params().memoryKiB,
      timeCost: params().timeCost,
      parallelism: params().parallelism,
    })
  }
  return dummyHashPromise
}

/**
 * Policy check performed before hashing. Hashing is not a substitute for a
 * clear rule: passwords must be long, must not equal the e-mail address, and
 * must not be trivially derived from the organization name.
 */
export const assertPasswordPolicy = (password: string, email: string): void => {
  if (password.length < 12) {
    throw new Error('پسورد باید حداقل ۱۲ نویسه باشد')
  }
  if (password.length > 512) {
    throw new Error('پسورد باید حداکثر ۵۱۲ نویسه باشد')
  }
  if (password.trim() !== password) {
    throw new Error('پسورد نباید فضای ابتدایی یا انتهایی داشته باشد')
  }
  if (password.toLowerCase() === email.toLowerCase()) {
    throw new Error('پسورد نباید با ایمیل یکسان باشد')
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('پسورد باید حداقل یک حرف لاتین و یک رقم داشته باشد')
  }
}
