-- CHARTS-DESIGN D0: DENTISTRY and PAEDIATRICS v2 carry a chart field and drop what it replaces (Q15; typed FDI, ruled
-- 2026-11-12), each removal with its note. A copy moves to a newer version only by the doctor's adoption, and never back.

ALTER TABLE specialty_templates ADD COLUMN "removal_notes" JSONB NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "specialty_templates_removal_notes_object" CHECK (jsonb_typeof("removal_notes") = 'object');

INSERT INTO specialty_templates (code, version, fields, removal_notes) VALUES
('DENTISTRY', 2, '[
  {"key": "dental_chart", "label": "Dental chart", "type": "chart", "component": "odontogram", "componentVersion": 1},
  {"key": "chief_dental_complaint", "label": "Chief dental complaint", "type": "text"},
  {"key": "oral_hygiene", "label": "Oral hygiene", "type": "choice", "choices": ["Good", "Fair", "Poor"]},
  {"key": "gingival_status", "label": "Gingival status", "type": "text"},
  {"key": "radiographs", "label": "Radiographs", "type": "text"},
  {"key": "procedure_done", "label": "Procedure done", "type": "text"},
  {"key": "anaesthesia", "label": "Anaesthesia", "type": "text"},
  {"key": "next_visit_plan", "label": "Next visit plan", "type": "text"}]', '{
  "teeth_involved": {"en": "replaced by the dental chart", "ar": "حلّ محلّه مخطط الأسنان"}}'),
('PAEDIATRICS', 2, '[
  {"key": "growth_chart", "label": "Growth chart", "type": "chart", "component": "growth", "componentVersion": 1},
  {"key": "feeding", "label": "Feeding", "type": "choice", "choices": ["Breast", "Formula", "Mixed", "Family diet"]},
  {"key": "vaccination_up_to_date", "label": "Vaccination up to date", "type": "yesno"},
  {"key": "developmental_concerns", "label": "Developmental concerns", "type": "text"},
  {"key": "informant", "label": "Informant", "type": "choice", "choices": ["Mother", "Father", "Other"]}]', '{
  "weight": {"en": "now read from the visit''s vitals", "ar": "تُقرأ الآن من العلامات الحيوية للزيارة"},
  "height": {"en": "now read from the visit''s vitals", "ar": "تُقرأ الآن من العلامات الحيوية للزيارة"},
  "head_circumference": {"en": "now read from the visit''s vitals", "ar": "تُقرأ الآن من العلامات الحيوية للزيارة"}}');

CREATE OR REPLACE FUNCTION enforce_section_template_defaults() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_template jsonb;
  v_field jsonb;
  v_keys text[] := '{}';
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.doctor_id, NEW.code, NEW.tenant_id) IS DISTINCT FROM (OLD.doctor_id, OLD.code, OLD.tenant_id) THEN
    RAISE EXCEPTION 'section template: the doctor and specialty of a copy are fixed' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.based_on_version < OLD.based_on_version THEN
    RAISE EXCEPTION 'section template: a copy on version % cannot move back to version %', OLD.based_on_version, NEW.based_on_version
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT fields INTO v_template FROM specialty_templates WHERE code = NEW.code AND version = NEW.based_on_version;
  FOR v_field IN SELECT value FROM jsonb_array_elements(NEW.fields) LOOP
    IF v_field->>'key' IS NULL OR v_field->>'key' = ANY (v_keys) THEN
      RAISE EXCEPTION 'section template: field key % is missing or repeated', v_field->>'key' USING ERRCODE = 'check_violation';
    END IF;
    v_keys := v_keys || (v_field->>'key');
    IF v_field->>'source' = 'default' THEN
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_template) t WHERE t.value = v_field - 'source' - 'hidden') THEN
        RAISE EXCEPTION 'section template: default field % differs from version %', v_field->>'key', NEW.based_on_version
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF v_field->>'source' = 'own' THEN
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_template) t WHERE t.value->>'key' = v_field->>'key') THEN
        RAISE EXCEPTION 'section template: own field % reuses a default key', v_field->>'key' USING ERRCODE = 'check_violation';
      END IF;
      IF v_field->>'type' = 'chart' THEN
        RAISE EXCEPTION 'section template: own field % cannot be a chart', v_field->>'key' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      RAISE EXCEPTION 'section template: field % has no source', v_field->>'key' USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_template) t WHERE NOT (t.value->>'key' = ANY (v_keys))) THEN
    RAISE EXCEPTION 'section template: a default field of version % is missing; hide it instead', NEW.based_on_version
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
