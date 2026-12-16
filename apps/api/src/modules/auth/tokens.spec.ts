import { describe, expect, it } from 'vitest'
import { generateToken, hashToken, tokensMatch } from './tokens.js'

describe('session tokens', () => {
  it('generates distinct high-entropy tokens', () => {
    const first = generateToken()
    const second = generateToken()
    expect(first).not.toBe(second)
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/u)
  })

  it('stores only a deterministic digest', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'))
    expect(hashToken('abc')).not.toBe(hashToken('abd'))
    expect(hashToken('abc')).toMatch(/^[a-f0-9]{64}$/u)
  })

  it('compares tokens in constant time', () => {
    expect(tokensMatch('value', 'value')).toBe(true)
    expect(tokensMatch('value', 'other')).toBe(false)
    expect(tokensMatch('short', 'longer-value')).toBe(false)
  })
})
