-- D-15 (Owner decision, 2026-12-17): an organization with accounting history
-- cannot be deleted physically. Organizations are deactivated through a soft
-- delete instead, and every financial relation stops an organisation delete
-- rather than cascading it.
--
-- Order matters: existing foreign keys are dropped first, the new ones are
-- added, and only then is the schema validated.

ALTER TABLE "Organization" ADD COLUMN "deletedAt" TIMESTAMP(3);
CREATE INDEX "Organization_deletedAt_idx" ON "Organization"("deletedAt");

ALTER TABLE "JournalEntry" DROP CONSTRAINT "JournalEntry_organizationId_fkey";
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT;

ALTER TABLE "JournalLine" DROP CONSTRAINT "JournalLine_organizationId_fkey";
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT;

ALTER TABLE "JournalEntryEvent" DROP CONSTRAINT "JournalEntryEvent_organizationId_fkey";
ALTER TABLE "JournalEntryEvent" ADD CONSTRAINT "JournalEntryEvent_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT;

-- A posted event is evidence of a document change; deleting an entry can no
-- longer drag its events away.
ALTER TABLE "JournalEntryEvent" DROP CONSTRAINT "JournalEntryEvent_entryId_fkey";
ALTER TABLE "JournalEntryEvent" ADD CONSTRAINT "JournalEntryEvent_entryId_fkey"
  FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT;

ALTER TABLE "AccountingPeriod" DROP CONSTRAINT "AccountingPeriod_organizationId_fkey";
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT;

ALTER TABLE "Account" DROP CONSTRAINT "Account_organizationId_fkey";
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT;

-- AuditLog lives in the baseline migration; guard the change so the migration
-- also applies to a database where that table has not been created yet.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'AuditLog' AND relkind = 'r') THEN
    ALTER TABLE "AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_organizationId_fkey";
    ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT;
  END IF;
END
$$;
