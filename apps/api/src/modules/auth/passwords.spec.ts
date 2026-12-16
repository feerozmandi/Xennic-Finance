import { describe, expect, it } from 'vitest'
import { assertPasswordPolicy, hashPassword, verifyPassword } from './passwords.js'

describe('password hashing', () => {
  it('verifies a hash produced by the same parameters', async () => {
    const hash = await hashPassword('Correct-Horse-9')
    expect(await verifyPassword(hash, 'Correct-Horse-9')).toBe(true)
    expect(await verifyPassword(hash, 'Correct-Horse-8')).toBe(false)
  })

  it('produces a different salt each time', async () => {
    const first = await hashPassword('Correct-Horse-9')
    const second = await hashPassword('Correct-Horse-9')
    expect(first).not.toBe(second)
  })

  it('enforces the password policy', () => {
    expect(() => assertPasswordPolicy('short', 'owner@example.com')).toThrow(/۱۲/)
    expect(() => assertPasswordPolicy('aaaaaaaaaaaa', 'owner@example.com')).toThrow(/حرف لاتین/)
    expect(() => assertPasswordPolicy('123456789012', 'owner@example.com')).toThrow(/حرف لاتین/)
    expect(() => assertPasswordPolicy('owner@example.com', 'owner@example.com')).toThrow(/ایمیل/)
    expect(() => assertPasswordPolicy('  Abcdef123456 ', 'owner@example.com')).toThrow(/فضای/)
  })
})
