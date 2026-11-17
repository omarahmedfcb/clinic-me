-- CHARTS-DESIGN §11 (R1): the pregnancy record as two append-only tables, episode facts and one row per antenatal visit, each save an
-- entry with a reason on re-save; and OBGYN v2 without the fields the record now holds (Q4), named in the adoption offer.
CREATE TYPE "PregnancyDating" AS ENUM ('LMP', 'ULTRASOUND');
CREATE TYPE "PregnancyOutcome" AS ENUM ('LIVE_BIRTH', 'STILLBIRTH', 'MISCARRIAGE', 'ECTOPIC', 'TERMINATION');
CREATE TYPE "DeliveryMode" AS ENUM ('VAGINAL', 'ASSISTED_VAGINAL', 'CAESAREAN');
CREATE TYPE "FetalMovement" AS ENUM ('PRESENT', 'REDUCED', 'ABSENT', 'NOT_ASSESSED');
CREATE TYPE "DipstickResult" AS ENUM ('NEGATIVE', 'TRACE', 'PLUS_1', 'PLUS_2', 'PLUS_3', 'PLUS_4');
CREATE TYPE "OedemaGrade" AS ENUM ('NONE', 'PLUS_1', 'PLUS_2', 'PLUS_3');

CREATE TABLE "pregnancy_episode_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "lmp" DATE,
    "edd" DATE NOT NULL,
    "dating" "PregnancyDating" NOT NULL,
    "lmp_edd" DATE,
    "scan_date" DATE,
    "scan_gestational_days" INTEGER,
    "gravida" INTEGER NOT NULL,
    "para" INTEGER NOT NULL,
    "abortions" INTEGER NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "outcome" "PregnancyOutcome",
    "outcome_on" DATE,
    "delivery_mode" "DeliveryMode",
    "reason" TEXT,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pregnancy_episode_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pregnancy_episode_entries_gpa" CHECK ("gravida" BETWEEN 1 AND 30 AND "para" >= 0 AND "abortions" >= 0 AND "para" + "abortions" < "gravida"),
    CONSTRAINT "pregnancy_episode_entries_ultrasound_has_its_scan" CHECK (
        ("dating" = 'ULTRASOUND' AND "scan_date" IS NOT NULL AND "scan_gestational_days" BETWEEN 35 AND 300)
        OR ("dating" = 'LMP' AND "lmp" IS NOT NULL AND "scan_date" IS NULL AND "scan_gestational_days" IS NULL)),
    CONSTRAINT "pregnancy_episode_entries_closed_has_its_outcome" CHECK (
        ("closed" AND "outcome" IS NOT NULL AND "outcome_on" IS NOT NULL) OR (NOT "closed" AND "outcome" IS NULL AND "outcome_on" IS NULL AND "delivery_mode" IS NULL)),
    CONSTRAINT "pregnancy_episode_entries_mode_only_for_a_birth" CHECK ("delivery_mode" IS NULL OR "outcome" IN ('LIVE_BIRTH', 'STILLBIRTH')),
    CONSTRAINT "pregnancy_episode_entries_reason_given" CHECK ("reason" IS NULL OR btrim("reason") <> '')
);
CREATE INDEX "pregnancy_episode_entries_tenant_id_patient_id_idx" ON "pregnancy_episode_entries"("tenant_id", "patient_id");
ALTER TABLE "pregnancy_episode_entries" ADD CONSTRAINT "pregnancy_episode_entries_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pregnancy_episode_entries" ADD CONSTRAINT "pregnancy_episode_entries_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pregnancy_episode_entries" ADD CONSTRAINT "pregnancy_episode_entries_recorded_by_user_id_fkey"
    FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "antenatal_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "fundal_height_cm" DECIMAL(4,1),
    "fetal_heart_bpm" INTEGER,
    "fetal_heart_not_heard" BOOLEAN NOT NULL DEFAULT false,
    "fetal_movement" "FetalMovement",
    "urine_protein" "DipstickResult",
    "urine_glucose" "DipstickResult",
    "oedema" "OedemaGrade",
    "notes" TEXT,
    "reason" TEXT,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "antenatal_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "antenatal_entries_fundal_height" CHECK ("fundal_height_cm" IS NULL OR "fundal_height_cm" BETWEEN 10 AND 45),
    CONSTRAINT "antenatal_entries_fetal_heart" CHECK (("fetal_heart_bpm" IS NULL OR "fetal_heart_bpm" BETWEEN 60 AND 220) AND NOT ("fetal_heart_not_heard" AND "fetal_heart_bpm" IS NOT NULL)),
    CONSTRAINT "antenatal_entries_notes" CHECK ("notes" IS NULL OR char_length("notes") <= 500),
    CONSTRAINT "antenatal_entries_reason_given" CHECK ("reason" IS NULL OR btrim("reason") <> '')
);
CREATE INDEX "antenatal_entries_tenant_id_episode_id_idx" ON "antenatal_entries"("tenant_id", "episode_id");
ALTER TABLE "antenatal_entries" ADD CONSTRAINT "antenatal_entries_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "antenatal_entries" ADD CONSTRAINT "antenatal_entries_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "antenatal_entries" ADD CONSTRAINT "antenatal_entries_visit_id_fkey"
    FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "antenatal_entries" ADD CONSTRAINT "antenatal_entries_recorded_by_user_id_fkey"
    FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE pregnancy_episode_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE pregnancy_episode_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pregnancy_episode_entries
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON pregnancy_episode_entries FROM clinic_os_app;
GRANT SELECT, INSERT ON pregnancy_episode_entries TO clinic_os_app;
CREATE TRIGGER pregnancy_episode_entries_append_only
  BEFORE UPDATE OR DELETE ON pregnancy_episode_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER pregnancy_episode_entries_audit AFTER INSERT OR UPDATE OR DELETE ON pregnancy_episode_entries
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE antenatal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE antenatal_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON antenatal_entries
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON antenatal_entries FROM clinic_os_app;
GRANT SELECT, INSERT ON antenatal_entries TO clinic_os_app;
CREATE TRIGGER antenatal_entries_append_only
  BEFORE UPDATE OR DELETE ON antenatal_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER antenatal_entries_audit AFTER INSERT OR UPDATE OR DELETE ON antenatal_entries
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

INSERT INTO specialty_templates (code, version, fields, removal_notes) VALUES
('OBGYN', 2, '[
  {"key": "contraception", "label": "Contraception", "type": "text"},
  {"key": "pregnancy_test", "label": "Pregnancy test", "type": "choice", "choices": ["Not done", "Negative", "Positive"]}]', '{
  "lmp": {"en": "now recorded in the pregnancy record", "ar": "تُسجَّل الآن في سجل الحمل"},
  "gestational_age": {"en": "now computed in the pregnancy record", "ar": "يُحسب الآن في سجل الحمل"},
  "gravida": {"en": "now recorded in the pregnancy record", "ar": "تُسجَّل الآن في سجل الحمل"},
  "para": {"en": "now recorded in the pregnancy record", "ar": "تُسجَّل الآن في سجل الحمل"},
  "abortions": {"en": "now recorded in the pregnancy record", "ar": "تُسجَّل الآن في سجل الحمل"},
  "edd": {"en": "now computed in the pregnancy record", "ar": "يُحسب الآن في سجل الحمل"},
  "fundal_height": {"en": "now recorded in the pregnancy record", "ar": "تُسجَّل الآن في سجل الحمل"},
  "foetal_heart": {"en": "now recorded in the pregnancy record", "ar": "تُسجَّل الآن في سجل الحمل"}}');
