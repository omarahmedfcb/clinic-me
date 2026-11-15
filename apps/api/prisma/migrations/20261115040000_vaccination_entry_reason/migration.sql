-- CHARTS-DESIGN §5.8 Q5 (ruled 2026-11-15): a correction to a dose already saved says why. The route requires it on a re-save;
-- the column is nullable because a first save has no prior entry to correct.
ALTER TABLE vaccination_entries ADD COLUMN reason TEXT;
ALTER TABLE vaccination_entries ADD CONSTRAINT vaccination_entries_reason_text
  CHECK (reason IS NULL OR (length(btrim(reason)) > 0 AND length(reason) <= 500));
