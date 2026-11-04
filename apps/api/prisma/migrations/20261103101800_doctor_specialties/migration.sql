-- Release F1 (docs/TEMPLATES-DESIGN.md §3, approved 2026-11-03): a doctor's fixed-list specialties, one specialty section each, in
-- `position` order. Today's free text maps only on an exact spelling below (trimmed; English case-folded); anything else waits for an admin.
CREATE TABLE "doctor_specialties" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_specialties_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doctor_specialties_code_listed" CHECK ("code" IN (
      'DERMATOLOGY', 'PAEDIATRICS', 'INTERNAL_MEDICINE', 'FAMILY_MEDICINE', 'OBGYN', 'OPHTHALMOLOGY',
      'ENT', 'ORTHOPAEDICS', 'CARDIOLOGY', 'DENTISTRY', 'PHYSIOTHERAPY')),
    CONSTRAINT "doctor_specialties_position_positive" CHECK ("position" >= 1)
);
CREATE UNIQUE INDEX "doctor_specialties_doctor_id_code_key" ON "doctor_specialties"("doctor_id", "code");
CREATE UNIQUE INDEX "doctor_specialties_doctor_id_position_key" ON "doctor_specialties"("doctor_id", "position");
CREATE INDEX "doctor_specialties_tenant_id_idx" ON "doctor_specialties"("tenant_id");
ALTER TABLE "doctor_specialties" ADD CONSTRAINT "doctor_specialties_doctor_id_fkey"
    FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_specialties" ADD CONSTRAINT "doctor_specialties_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE doctor_specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_specialties FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doctor_specialties
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, DELETE ON doctor_specialties TO clinic_os_app;
CREATE TRIGGER doctor_specialties_audit AFTER INSERT OR UPDATE OR DELETE ON doctor_specialties
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

-- The exact spellings. A wrong mapping would put the wrong fields on a doctor's form; a missing one only waits for an admin.
-- The backfill writes audited rows, so it binds the system actor for the session and clears it straight after (see #241).
SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
INSERT INTO doctor_specialties (id, tenant_id, doctor_id, code, position)
SELECT uuid_generate_v7(), d.tenant_id, d.id, s.code, 1
FROM doctors d JOIN (VALUES
  ('الأمراض الجلدية', 'DERMATOLOGY'), ('جلدية', 'DERMATOLOGY'), ('dermatology', 'DERMATOLOGY'),
  ('طب الأطفال', 'PAEDIATRICS'), ('أطفال', 'PAEDIATRICS'), ('paediatrics', 'PAEDIATRICS'), ('pediatrics', 'PAEDIATRICS'),
  ('الباطنة', 'INTERNAL_MEDICINE'), ('باطنة', 'INTERNAL_MEDICINE'), ('الباطنة العامة', 'INTERNAL_MEDICINE'), ('internal medicine', 'INTERNAL_MEDICINE'),
  ('طب الأسرة', 'FAMILY_MEDICINE'), ('family medicine', 'FAMILY_MEDICINE'), ('general practice', 'FAMILY_MEDICINE'),
  ('نساء وتوليد', 'OBGYN'), ('أمراض النساء والتوليد', 'OBGYN'), ('obstetrics and gynaecology', 'OBGYN'), ('ob/gyn', 'OBGYN'),
  ('رمد', 'OPHTHALMOLOGY'), ('طب العيون', 'OPHTHALMOLOGY'), ('ophthalmology', 'OPHTHALMOLOGY'),
  ('أنف وأذن وحنجرة', 'ENT'), ('ent', 'ENT'),
  ('عظام', 'ORTHOPAEDICS'), ('جراحة العظام', 'ORTHOPAEDICS'), ('orthopaedics', 'ORTHOPAEDICS'), ('orthopedics', 'ORTHOPAEDICS'),
  ('قلب', 'CARDIOLOGY'), ('أمراض القلب', 'CARDIOLOGY'), ('cardiology', 'CARDIOLOGY'),
  ('أسنان', 'DENTISTRY'), ('طب الأسنان', 'DENTISTRY'), ('dentistry', 'DENTISTRY'),
  ('علاج طبيعي', 'PHYSIOTHERAPY'), ('physiotherapy', 'PHYSIOTHERAPY')
) AS s (spelling, code) ON s.spelling = lower(btrim(d.specialty));
SELECT set_config('app.current_actor_id', '', false);
