-- Release F2 (docs/TEMPLATES-DESIGN.md §4–5): the vendor's default fields per specialty, versioned, and each doctor's own copy.
-- A copy may hide, reorder and add fields; a default field it carries must match its version exactly, so a rename is refused here.
CREATE TABLE "specialty_templates" (
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "fields" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "specialty_templates_pkey" PRIMARY KEY ("code", "version"),
    CONSTRAINT "specialty_templates_code_listed" CHECK ("code" IN (
      'DERMATOLOGY', 'PAEDIATRICS', 'INTERNAL_MEDICINE', 'FAMILY_MEDICINE', 'OBGYN', 'OPHTHALMOLOGY',
      'ENT', 'ORTHOPAEDICS', 'CARDIOLOGY', 'DENTISTRY', 'PHYSIOTHERAPY')),
    CONSTRAINT "specialty_templates_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "specialty_templates_fields_array" CHECK (jsonb_typeof("fields") = 'array')
);
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON specialty_templates FROM clinic_os_app;
GRANT SELECT ON specialty_templates TO clinic_os_app;

CREATE TABLE "doctor_section_templates" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "based_on_version" INTEGER NOT NULL,
    "fields" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "doctor_section_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doctor_section_templates_fields_array" CHECK (jsonb_typeof("fields") = 'array')
);
CREATE UNIQUE INDEX "doctor_section_templates_doctor_id_code_key" ON "doctor_section_templates"("doctor_id", "code");
CREATE INDEX "doctor_section_templates_tenant_id_idx" ON "doctor_section_templates"("tenant_id");
ALTER TABLE "doctor_section_templates" ADD CONSTRAINT "doctor_section_templates_doctor_id_fkey"
    FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_section_templates" ADD CONSTRAINT "doctor_section_templates_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_section_templates" ADD CONSTRAINT "doctor_section_templates_template_fkey"
    FOREIGN KEY ("code", "based_on_version") REFERENCES "specialty_templates"("code", "version") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE doctor_section_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_section_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doctor_section_templates
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE DELETE, TRUNCATE ON doctor_section_templates FROM clinic_os_app;
GRANT SELECT, INSERT, UPDATE ON doctor_section_templates TO clinic_os_app;
CREATE TRIGGER doctor_section_templates_audit AFTER INSERT OR UPDATE OR DELETE ON doctor_section_templates
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE FUNCTION enforce_section_template_defaults() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_template jsonb;
  v_field jsonb;
  v_keys text[] := '{}';
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.doctor_id, NEW.code, NEW.tenant_id) IS DISTINCT FROM (OLD.doctor_id, OLD.code, OLD.tenant_id) THEN
    RAISE EXCEPTION 'section template: the doctor and specialty of a copy are fixed' USING ERRCODE = 'check_violation';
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
CREATE TRIGGER doctor_section_templates_defaults BEFORE INSERT OR UPDATE ON doctor_section_templates
  FOR EACH ROW EXECUTE FUNCTION enforce_section_template_defaults();

INSERT INTO specialty_templates (code, version, fields) VALUES
('DERMATOLOGY', 1, '[
  {"key": "lesion_site", "label": "Lesion site", "type": "text"},
  {"key": "morphology", "label": "Morphology", "type": "choice", "choices": ["Macule", "Papule", "Plaque", "Nodule", "Vesicle", "Pustule", "Other"]},
  {"key": "distribution", "label": "Distribution", "type": "choice", "choices": ["Localised", "Generalised", "Symmetrical", "Dermatomal"]},
  {"key": "duration", "label": "Duration", "type": "text"},
  {"key": "itch", "label": "Itch", "type": "yesno"},
  {"key": "fitzpatrick_type", "label": "Fitzpatrick skin type", "type": "choice", "choices": ["I", "II", "III", "IV", "V", "VI"]},
  {"key": "previous_treatment", "label": "Previous treatment", "type": "text"},
  {"key": "photos_taken", "label": "Photos taken", "type": "yesno"}]'),
('PAEDIATRICS', 1, '[
  {"key": "weight", "label": "Weight", "type": "number", "unit": "kg"},
  {"key": "height", "label": "Length/height", "type": "number", "unit": "cm"},
  {"key": "head_circumference", "label": "Head circumference", "type": "number", "unit": "cm"},
  {"key": "feeding", "label": "Feeding", "type": "choice", "choices": ["Breast", "Formula", "Mixed", "Family diet"]},
  {"key": "vaccination_up_to_date", "label": "Vaccination up to date", "type": "yesno"},
  {"key": "developmental_concerns", "label": "Developmental concerns", "type": "text"},
  {"key": "informant", "label": "Informant", "type": "choice", "choices": ["Mother", "Father", "Other"]}]'),
('INTERNAL_MEDICINE', 1, '[
  {"key": "chronic_conditions", "label": "Chronic conditions", "type": "text"},
  {"key": "medications_reviewed", "label": "Current medications reviewed", "type": "yesno"},
  {"key": "bmi", "label": "BMI", "type": "number"},
  {"key": "random_blood_glucose", "label": "Random blood glucose", "type": "number", "unit": "mg/dL"},
  {"key": "smoking", "label": "Smoking", "type": "choice", "choices": ["Never", "Former", "Current"]},
  {"key": "systems_review", "label": "Systems review", "type": "long"},
  {"key": "hba1c", "label": "HbA1c", "type": "number", "unit": "%"}]'),
('FAMILY_MEDICINE', 1, '[
  {"key": "problem_duration", "label": "Presenting problem duration", "type": "text"},
  {"key": "chronic_conditions", "label": "Chronic conditions", "type": "text"},
  {"key": "smoking", "label": "Smoking", "type": "choice", "choices": ["Never", "Former", "Current"]},
  {"key": "bmi", "label": "BMI", "type": "number"},
  {"key": "screening_due", "label": "Screening due", "type": "text"},
  {"key": "referral_needed", "label": "Referral needed", "type": "yesno"}]'),
('OBGYN', 1, '[
  {"key": "lmp", "label": "LMP", "type": "date"},
  {"key": "gestational_age", "label": "Gestational age (weeks+days)", "type": "text"},
  {"key": "gravida", "label": "Gravida", "type": "number"},
  {"key": "para", "label": "Para", "type": "number"},
  {"key": "abortions", "label": "Abortions", "type": "number"},
  {"key": "edd", "label": "EDD", "type": "date"},
  {"key": "contraception", "label": "Contraception", "type": "text"},
  {"key": "pregnancy_test", "label": "Pregnancy test", "type": "choice", "choices": ["Not done", "Negative", "Positive"]},
  {"key": "fundal_height", "label": "Fundal height", "type": "number", "unit": "cm"},
  {"key": "foetal_heart", "label": "Foetal heart", "type": "choice", "choices": ["Not assessed", "Heard", "Not heard"]}]'),
('OPHTHALMOLOGY', 1, '[
  {"key": "visual_acuity_right", "label": "Visual acuity right", "type": "text"},
  {"key": "visual_acuity_left", "label": "Visual acuity left", "type": "text"},
  {"key": "iop_right", "label": "IOP right", "type": "number", "unit": "mmHg"},
  {"key": "iop_left", "label": "IOP left", "type": "number", "unit": "mmHg"},
  {"key": "refraction_right", "label": "Refraction right", "type": "text"},
  {"key": "refraction_left", "label": "Refraction left", "type": "text"},
  {"key": "anterior_segment", "label": "Anterior segment", "type": "long"},
  {"key": "fundus", "label": "Fundus", "type": "long"},
  {"key": "glasses_worn", "label": "Glasses worn", "type": "yesno"}]'),
('ENT', 1, '[
  {"key": "ear_findings", "label": "Ear findings", "type": "long"},
  {"key": "nose_findings", "label": "Nose findings", "type": "long"},
  {"key": "throat_findings", "label": "Throat findings", "type": "long"},
  {"key": "hearing_complaint", "label": "Hearing complaint", "type": "yesno"},
  {"key": "tinnitus", "label": "Tinnitus", "type": "yesno"},
  {"key": "vertigo", "label": "Vertigo", "type": "yesno"},
  {"key": "neck_lymph_nodes", "label": "Neck lymph nodes", "type": "text"}]'),
('ORTHOPAEDICS', 1, '[
  {"key": "site", "label": "Site", "type": "text"},
  {"key": "side", "label": "Side", "type": "choice", "choices": ["Right", "Left", "Bilateral"]},
  {"key": "mechanism_of_injury", "label": "Mechanism of injury", "type": "text"},
  {"key": "range_of_movement", "label": "Range of movement", "type": "text"},
  {"key": "pain_score", "label": "Pain score", "type": "number", "min": 0, "max": 10},
  {"key": "swelling", "label": "Swelling", "type": "yesno"},
  {"key": "neurovascular_status", "label": "Neurovascular status", "type": "choice", "choices": ["Intact", "Impaired"]},
  {"key": "imaging_reviewed", "label": "Imaging reviewed", "type": "text"}]'),
('CARDIOLOGY', 1, '[
  {"key": "chest_pain", "label": "Chest pain", "type": "yesno"},
  {"key": "dyspnoea_class", "label": "Dyspnoea class", "type": "choice", "choices": ["NYHA I", "NYHA II", "NYHA III", "NYHA IV"]},
  {"key": "palpitations", "label": "Palpitations", "type": "yesno"},
  {"key": "ecg", "label": "ECG", "type": "text"},
  {"key": "echo", "label": "Echo", "type": "text"},
  {"key": "oedema", "label": "Oedema", "type": "yesno"},
  {"key": "risk_factors", "label": "Risk factors", "type": "text"}]'),
('DENTISTRY', 1, '[
  {"key": "teeth_involved", "label": "Teeth involved (FDI)", "type": "text"},
  {"key": "chief_dental_complaint", "label": "Chief dental complaint", "type": "text"},
  {"key": "oral_hygiene", "label": "Oral hygiene", "type": "choice", "choices": ["Good", "Fair", "Poor"]},
  {"key": "gingival_status", "label": "Gingival status", "type": "text"},
  {"key": "radiographs", "label": "Radiographs", "type": "text"},
  {"key": "procedure_done", "label": "Procedure done", "type": "text"},
  {"key": "anaesthesia", "label": "Anaesthesia", "type": "text"},
  {"key": "next_visit_plan", "label": "Next visit plan", "type": "text"}]'),
('PHYSIOTHERAPY', 1, '[
  {"key": "region", "label": "Region", "type": "text"},
  {"key": "pain_score", "label": "Pain score", "type": "number", "min": 0, "max": 10},
  {"key": "range_of_movement", "label": "Range of movement", "type": "text"},
  {"key": "strength", "label": "Strength", "type": "text"},
  {"key": "session_number", "label": "Session number", "type": "number"},
  {"key": "exercises_given", "label": "Exercises given", "type": "long"},
  {"key": "progress", "label": "Progress since last session", "type": "choice", "choices": ["Better", "Same", "Worse"]}]');
