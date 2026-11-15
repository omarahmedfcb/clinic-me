-- CHARTS-DESIGN §5 (V): a child's vaccination record as append-only entries, VACCINE_DUE reminders that name a patient rather than an
-- appointment, and PAEDIATRICS v3 without the deferred growth chart field.
CREATE TYPE "VaccinationKind" AS ENUM ('COMPULSORY', 'OPTIONAL');
CREATE TYPE "VaccinationPlace" AS ENUM ('THIS_CLINIC', 'MOH_OFFICE', 'ELSEWHERE');

CREATE TABLE "vaccination_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "dose_key" TEXT NOT NULL,
    "schedule_version" TEXT NOT NULL,
    "kind" "VaccinationKind" NOT NULL,
    "vaccine_name" TEXT NOT NULL,
    "due_on" DATE,
    "given" BOOLEAN NOT NULL,
    "given_on" DATE,
    "given_at" "VaccinationPlace",
    "next_dose_on" DATE,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vaccination_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vaccination_entries_dose_key_given" CHECK (btrim("dose_key") <> ''),
    CONSTRAINT "vaccination_entries_name_given" CHECK (btrim("vaccine_name") <> ''),
    CONSTRAINT "vaccination_entries_given_has_its_date" CHECK (("given" AND "given_on" IS NOT NULL AND "given_at" IS NOT NULL) OR (NOT "given" AND "given_on" IS NULL AND "given_at" IS NULL))
);
CREATE INDEX "vaccination_entries_tenant_id_patient_id_dose_key_idx" ON "vaccination_entries"("tenant_id", "patient_id", "dose_key");
ALTER TABLE "vaccination_entries" ADD CONSTRAINT "vaccination_entries_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vaccination_entries" ADD CONSTRAINT "vaccination_entries_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vaccination_entries" ADD CONSTRAINT "vaccination_entries_recorded_by_user_id_fkey"
    FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE vaccination_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE vaccination_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vaccination_entries
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON vaccination_entries FROM clinic_os_app;
GRANT SELECT, INSERT ON vaccination_entries TO clinic_os_app;
CREATE TRIGGER vaccination_entries_append_only
  BEFORE UPDATE OR DELETE ON vaccination_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER vaccination_entries_audit AFTER INSERT OR UPDATE OR DELETE ON vaccination_entries
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE outbound_message_intents ADD COLUMN patient_id UUID REFERENCES patients(id) ON DELETE RESTRICT;
ALTER TABLE outbound_message_intents ALTER COLUMN appointment_id DROP NOT NULL;
ALTER TABLE outbound_message_intents DROP CONSTRAINT outbound_message_intents_kind_known;
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_kind_known
    CHECK (kind IN ('APPOINTMENT_REMINDER', 'REMINDER_AUTO_CANCELLED', 'CALL_IN', 'VISIT_DOCUMENTS', 'VACCINE_DUE'));
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_names_its_subject
    CHECK ((kind = 'VACCINE_DUE' AND patient_id IS NOT NULL AND appointment_id IS NULL) OR (kind <> 'VACCINE_DUE' AND appointment_id IS NOT NULL));
CREATE INDEX outbound_message_intents_patient_idx ON outbound_message_intents (patient_id, kind) WHERE patient_id IS NOT NULL;

INSERT INTO specialty_templates (code, version, fields, removal_notes) VALUES
('PAEDIATRICS', 3, '[
  {"key": "feeding", "label": "Feeding", "type": "choice", "choices": ["Breast", "Formula", "Mixed", "Family diet"]},
  {"key": "vaccination_up_to_date", "label": "Vaccination up to date", "type": "yesno"},
  {"key": "developmental_concerns", "label": "Developmental concerns", "type": "text"},
  {"key": "informant", "label": "Informant", "type": "choice", "choices": ["Mother", "Father", "Other"]}]', '{
  "weight": {"en": "now read from the visit''s vitals", "ar": "تُقرأ الآن من العلامات الحيوية للزيارة"},
  "height": {"en": "now read from the visit''s vitals", "ar": "تُقرأ الآن من العلامات الحيوية للزيارة"},
  "head_circumference": {"en": "now read from the visit''s vitals", "ar": "تُقرأ الآن من العلامات الحيوية للزيارة"},
  "growth_chart": {"en": "growth charts are deferred", "ar": "تم تأجيل منحنيات النمو"}}');

CREATE FUNCTION platform_vaccine_reminders_waiting()
RETURNS TABLE (tenant_id uuid, waiting integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_is_admin boolean;
BEGIN
  v_actor_id := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'platform_vaccine_reminders_waiting() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_vaccine_reminders_waiting() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT i.tenant_id, count(*)::int
    FROM outbound_message_intents i
   WHERE i.kind = 'VACCINE_DUE' AND i.status = 'PENDING' AND (i.last_error = 'TEMPLATE_NOT_CONFIGURED' OR i.next_attempt_at <= now())
   GROUP BY i.tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION platform_vaccine_reminders_waiting() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_vaccine_reminders_waiting() TO clinic_os_app;
ALTER FUNCTION platform_vaccine_reminders_waiting() OWNER TO clinic_os_definer;
