-- Xennic Finance Phase 2.1: draft journal foundation.
-- Additive migration only. It creates the accounting tables, their enums and
-- the integrity triggers required by the ledger rules; it never drops or
-- rewrites an existing object.

CREATE TYPE "JournalEntryStatus" AS ENUM ('DRAFT', 'POSTED', 'VOID');
CREATE TYPE "JournalLineSide" AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'CLOSED');

CREATE TABLE "Account" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "AccountType" NOT NULL,
  "normalBalance" "JournalLineSide" NOT NULL,
  "parentId" UUID REFERENCES "Account"("id") ON DELETE SET NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "Account_org_code_key" UNIQUE ("organizationId", "code")
);

CREATE INDEX "Account_organizationId_idx" ON "Account" ("organizationId");
CREATE INDEX "Account_organizationId_isActive_idx" ON "Account" ("organizationId", "isActive");
CREATE INDEX "Account_organizationId_type_idx" ON "Account" ("organizationId", "type");
CREATE INDEX "Account_parentId_idx" ON "Account" ("parentId");

CREATE TABLE "JournalEntry" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "status" "JournalEntryStatus" NOT NULL DEFAULT 'DRAFT',
  "entryDate" TIMESTAMPTZ NOT NULL,
  "description" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "deletedAt" TIMESTAMPTZ,
  "reversalOfEntryId" UUID REFERENCES "JournalEntry"("id") ON DELETE SET NULL,
  CONSTRAINT "JournalEntry_org_idempotency_key" UNIQUE ("organizationId", "idempotencyKey")
);

CREATE INDEX "JournalEntry_organizationId_status_idx" ON "JournalEntry" ("organizationId", "status");
CREATE INDEX "JournalEntry_organizationId_entryDate_idx" ON "JournalEntry" ("organizationId", "entryDate");
CREATE INDEX "JournalEntry_reversalOfEntryId_idx" ON "JournalEntry" ("reversalOfEntryId");

CREATE TABLE "JournalLine" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "entryId" UUID NOT NULL REFERENCES "JournalEntry"("id") ON DELETE CASCADE,
  "accountId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE RESTRICT,
  "side" "JournalLineSide" NOT NULL,
  "amountMinor" NUMERIC(24,0) NOT NULL CHECK ("amountMinor" > 0),
  "memo" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX "JournalLine_entryId_idx" ON "JournalLine" ("entryId");
CREATE INDEX "JournalLine_organizationId_accountId_idx" ON "JournalLine" ("organizationId", "accountId");

CREATE TABLE "AccountingPeriod" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "fiscalYear" INTEGER NOT NULL,
  "number" INTEGER NOT NULL,
  "startDate" TIMESTAMPTZ NOT NULL,
  "endDate" TIMESTAMPTZ NOT NULL,
  "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "AccountingPeriod_org_year_number_key" UNIQUE ("organizationId", "fiscalYear", "number")
);

CREATE INDEX "AccountingPeriod_organizationId_startDate_endDate_idx" ON "AccountingPeriod" ("organizationId", "startDate", "endDate");

CREATE TABLE "JournalEntryEvent" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "entryId" UUID NOT NULL REFERENCES "JournalEntry"("id") ON DELETE CASCADE,
  "eventType" TEXT NOT NULL,
  "actorUserId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "beforeState" JSONB,
  "afterState" JSONB,
  "reason" TEXT,
  "correlationId" TEXT
);

CREATE INDEX "JournalEntryEvent_entryId_occurredAt_idx" ON "JournalEntryEvent" ("entryId", "occurredAt");
CREATE INDEX "JournalEntryEvent_organizationId_occurredAt_idx" ON "JournalEntryEvent" ("organizationId", "occurredAt");

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------

-- A line may only reference an account and an entry belonging to the same
-- organization. Prisma cannot express this composite relationship, so the
-- database enforces it explicitly.
CREATE OR REPLACE FUNCTION enforce_journal_line_organization()
RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" <> (SELECT organization_id FROM "JournalEntry" WHERE id = NEW."entryId")
     OR NEW."organizationId" <> (SELECT organization_id FROM "Account" WHERE id = NEW."accountId") THEN
    RAISE EXCEPTION 'journal line organization mismatch for entry % and account %',
      NEW."entryId", NEW."accountId"
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "JournalLine_organization_check"
BEFORE INSERT OR UPDATE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION enforce_journal_line_organization();

-- Lines of a posted entry are immutable; drafts may be edited freely.
CREATE OR REPLACE FUNCTION forbid_line_change_on_posted_entry()
RETURNS trigger AS $$
DECLARE entry_status "JournalEntryStatus";
BEGIN
  SELECT status INTO entry_status FROM "JournalEntry" WHERE id = OLD."entryId";
  IF entry_status = 'POSTED' THEN
    RAISE EXCEPTION 'journal line % belongs to a posted entry', OLD."id"
      USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "JournalLine_posted_immutability"
BEFORE DELETE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION forbid_line_change_on_posted_entry();

-- A posted entry can never be updated or deleted.
CREATE OR REPLACE FUNCTION forbid_posted_entry_mutation()
RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'POSTED' THEN
    RAISE EXCEPTION 'posted journal entry % is immutable', OLD."id"
      USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "JournalEntry_posted_immutability"
BEFORE UPDATE OR DELETE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION forbid_posted_entry_mutation();

-- Balance is checked at commit time so that multi-line inserts succeed as a
-- single transaction without an intermediate unbalanced state.
CREATE OR REPLACE FUNCTION check_journal_line_balance()
RETURNS trigger AS $$
DECLARE
  target_entry UUID;
  total_debit NUMERIC;
  total_credit NUMERIC;
BEGIN
  target_entry := COALESCE(NEW."entryId", OLD."entryId");
  SELECT COALESCE(SUM(CASE WHEN "side" = 'DEBIT' THEN "amountMinor" ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN "side" = 'CREDIT' THEN "amountMinor" ELSE 0 END), 0)
    INTO total_debit, total_credit
    FROM "JournalLine"
    WHERE "entryId" = target_entry;
  IF total_debit <> total_credit THEN
    RAISE EXCEPTION 'journal entry % is not balanced: debit %, credit %',
      target_entry, total_debit, total_credit
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "JournalLine_balance_check"
AFTER INSERT OR UPDATE OR DELETE ON "JournalLine"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_journal_line_balance();
