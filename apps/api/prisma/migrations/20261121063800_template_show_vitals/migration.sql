-- Ruled 2026-11-21: the vitals section is part of a specialty template's version. Shown by default; DENTISTRY and ENT get a new version that
-- hides it, offered through adoption; a specialty whose records read vitals (OBGYN, NUTRITION, PAEDIATRICS) can never hide it.
ALTER TABLE specialty_templates ADD COLUMN show_vitals boolean NOT NULL DEFAULT true;
ALTER TABLE specialty_templates ADD CONSTRAINT specialty_templates_vitals_kept_where_read
  CHECK (show_vitals OR code NOT IN ('OBGYN', 'NUTRITION', 'PAEDIATRICS'));

INSERT INTO specialty_templates (code, version, fields, removal_notes, show_vitals)
SELECT t.code, t.version + 1, t.fields, t.removal_notes, false
  FROM specialty_templates t
 WHERE t.code IN ('DENTISTRY', 'ENT')
   AND t.version = (SELECT max(latest.version) FROM specialty_templates latest WHERE latest.code = t.code);
