import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Guards against drift between the hand-authored baseline migration and the
 * Prisma schema contract. This is not a substitute for applying the migration
 * to a real PostgreSQL instance (that is verified in CI with Docker).
 */
const MIGRATION = fileURLToPath(
  new URL('../../prisma/migrations/20261215000000_init/migration.sql', import.meta.url),
)

const sql = readFileSync(MIGRATION, 'utf8')

const REQUIRED_OBJECTS: ReadonlyArray<readonly [string, RegExp]> = [
  ['pgcrypto extension', /CREATE EXTENSION IF NOT EXISTS pgcrypto/],
  ['Role enum', /CREATE TYPE "Role" AS ENUM/],
  ['Organization table', /CREATE TABLE "Organization"/],
  ['User table', /CREATE TABLE "User"/],
  ['Session table', /CREATE TABLE "Session"/],
  ['AuditLog table', /CREATE TABLE "AuditLog"/],
  ['unique organization email', /"User_org_email_key"/],
  ['unique session token hash', /"Session_tokenHash_key"/],
  ['organization index', /"User_organizationId_idx"/],
  ['session user index', /"Session_userId_idx"/],
  ['session expiry index', /"Session_expiresAt_idx"/],
  ['audit organization index', /"AuditLog_organization_createdAt_idx"/],
  ['audit actor index', /"AuditLog_actorUserId_idx"/],
]

describe('baseline migration', () => {
  it.each(REQUIRED_OBJECTS)('defines %s', (_label, pattern) => {
    expect(sql).toMatch(pattern)
  })

  it('does not drop existing tables', () => {
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i)
  })
})
