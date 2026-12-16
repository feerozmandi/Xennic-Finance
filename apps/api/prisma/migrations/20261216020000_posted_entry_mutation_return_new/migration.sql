-- A BEFORE UPDATE trigger that returns OLD cancels the statement: PostgreSQL
-- treats OLD as "skip this row". forbid_posted_entry_mutation() returned OLD on
-- every non-POSTED update, so ordinary edits of draft entries were silently
-- discarded, and a status change to POSTED was discarded as well - which then
-- made later updates of "posted" entries look permitted.
--
-- Return NEW for UPDATE so draft rows are updated; keep returning OLD for
-- DELETE, where OLD is the correct "allow the delete" value. POSTED rows are
-- still rejected with SQLSTATE 23514 before either branch.
CREATE OR REPLACE FUNCTION forbid_posted_entry_mutation()
RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'POSTED' THEN
    RAISE EXCEPTION 'posted journal entry % is immutable', OLD."id"
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
