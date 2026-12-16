import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Opaque token helpers.
 *
 * Tokens are generated with 256 bits of entropy and stored only as SHA-256
 * digests. SHA-256 is appropriate here because the token is uniformly random
 * (not a password), so rainbow tables and offline guessing are infeasible.
 */
export const generateToken = (bytes = 32): string => randomBytes(bytes).toString('base64url')

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')

export const tokensMatch = (provided: string, expected: string): boolean => {
  const left = Buffer.from(provided)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}
