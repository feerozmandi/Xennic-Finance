-- Phase 2.1 corrective migration (additive; the earlier migration is left
-- untouched because applied migrations must not be rewritten).
--
-- 1. enforce_journal_line_organization() selected snake_case columns
--    (`organization_id`) that do not exist in the camelCase tables, so a valid
--    line insert would have failed at runtime. The function now uses quoted
--    camelCase columns and rejects missing rows explicitly with SQLSTATE 23514.
--    Quoting matters: the tables were created with quoted camelCase names, and
--    PL/pgSQL folds unquoted identifiers to lowercase, so an unquoted
--    `organizationId` would not resolve to `"organizationId"`.
-- 2. forbid_line_change_on_posted_entry() guarded DELETE only. It now guards
--    UPDATE as well, so amounts, sides and memos of lines belonging to a posted
--    entry cannot change; moving a line to another posted entry is rejected too.
-- 3. All trigger bodies quote every camelCase column reference for the same
--    reason; otherwise the trigger itself fails at runtime with
--    `column "organizationid" does not exist`.

CREATE OR REPLACE FUNCTION enforce_journal_line_organization()
RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "JournalEntry" WHERE "id" = NEW."entryId") THEN
    RAISE EXCEPTION 'journal line % references a missing journal entry', NEW."id"
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Account" WHERE "id" = NEW."accountId") THEN
    RAISE EXCEPTION 'journal line % references a missing account', NEW."id"
      USING ERRCODE = '23514';
  END IF;
  IF NEW."organizationId" <> (SELECT "organizationId" FROM "JournalEntry" WHERE "id" = NEW."entryId")
     OR NEW."organizationId" <> (SELECT "organizationId" FROM "Account" WHERE "id" = NEW."accountId") THEN
    RAISE EXCEPTION 'journal line organization mismatch for entry % and account %',
      NEW."entryId", NEW."accountId"
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION forbid_line_change_on_posted_entry()
RETURNS trigger AS $$
DECLARE entry_status "JournalEntryStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- A missing parent means the line is being removed by the organization
    -- cascade; there is no posted entry left to protect.
    SELECT "status" INTO entry_status FROM "JournalEntry" WHERE "id" = OLD."entryId";
    IF entry_status IS NULL THEN
      RETURN OLD;
    END IF;
    IF entry_status = 'POSTED' THEN
      RAISE EXCEPTION 'journal line % belongs to a posted entry', OLD."id"
        USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM "JournalEntry" WHERE "id" = OLD."entryId") THEN
    RAISE EXCEPTION 'journal line % references a missing journal entry', OLD."id"
      USING ERRCODE = '23514';
  END IF;

  SELECT "status" INTO entry_status FROM "JournalEntry" WHERE "id" = OLD."entryId";
  IF entry_status = 'POSTED' THEN
    RAISE EXCEPTION 'journal line % belongs to a posted entry', OLD."id"
      USING ERRCODE = '23514';
  END IF;

  IF NEW."entryId" IS DISTINCT FROM OLD."entryId" THEN
    SELECT "status" INTO entry_status FROM "JournalEntry" WHERE "id" = NEW."entryId";
    IF entry_status = 'POSTED' THEN
      RAISE EXCEPTION 'journal line % would be attached to a posted entry', NEW."id"
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "JournalLine_posted_immutability" ON "JournalLine";
CREATE TRIGGER "JournalLine_posted_immutability"
BEFORE UPDATE OR DELETE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION forbid_line_change_on_posted_entry();
