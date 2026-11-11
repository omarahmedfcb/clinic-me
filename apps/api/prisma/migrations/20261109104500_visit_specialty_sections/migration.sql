-- Release F3 (docs/TEMPLATES-DESIGN.md §6): a visit's specialty section, holding the fields as they were when it was opened.
-- The snapshot is fixed once written and there is no delete; audit_row_change() is restated with the section tables' branch.
CREATE TABLE "visit_specialty_sections" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "based_on_version" INTEGER NOT NULL,
    "fields_as_used" JSONB NOT NULL,
    "field_values" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "visit_specialty_sections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visit_specialty_sections_code_listed" CHECK ("code" IN (
      'DERMATOLOGY', 'PAEDIATRICS', 'INTERNAL_MEDICINE', 'FAMILY_MEDICINE', 'OBGYN', 'OPHTHALMOLOGY',
      'ENT', 'ORTHOPAEDICS', 'CARDIOLOGY', 'DENTISTRY', 'PHYSIOTHERAPY')),
    CONSTRAINT "visit_specialty_sections_fields_array" CHECK (jsonb_typeof("fields_as_used") = 'array'),
    CONSTRAINT "visit_specialty_sections_values_object" CHECK (jsonb_typeof("field_values") = 'object'),
    CONSTRAINT "visit_specialty_sections_revision_nonnegative" CHECK ("revision" >= 0)
);
CREATE UNIQUE INDEX "visit_specialty_sections_visit_id_code_key" ON "visit_specialty_sections"("visit_id", "code");
CREATE INDEX "visit_specialty_sections_tenant_id_visit_id_idx" ON "visit_specialty_sections"("tenant_id", "visit_id");
ALTER TABLE "visit_specialty_sections" ADD CONSTRAINT "visit_specialty_sections_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_specialty_sections" ADD CONSTRAINT "visit_specialty_sections_visit_id_fkey"
    FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_specialty_sections" ADD CONSTRAINT "visit_specialty_sections_doctor_id_fkey"
    FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_specialty_sections" ADD CONSTRAINT "visit_specialty_sections_template_fkey"
    FOREIGN KEY ("code", "based_on_version") REFERENCES "specialty_templates"("code", "version") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE visit_specialty_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit_specialty_sections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON visit_specialty_sections
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE DELETE, TRUNCATE ON visit_specialty_sections FROM clinic_os_app;
GRANT SELECT, INSERT, UPDATE ON visit_specialty_sections TO clinic_os_app;
CREATE TRIGGER visit_specialty_sections_audit AFTER INSERT OR UPDATE OR DELETE ON visit_specialty_sections
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE FUNCTION keep_section_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.tenant_id, NEW.visit_id, NEW.doctor_id, NEW.code, NEW.based_on_version, NEW.fields_as_used)
     IS DISTINCT FROM (OLD.tenant_id, OLD.visit_id, OLD.doctor_id, OLD.code, OLD.based_on_version, OLD.fields_as_used) THEN
    RAISE EXCEPTION 'specialty section: the snapshot a section was opened with is fixed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'visit_specialty_sections_snapshot_fixed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER visit_specialty_sections_snapshot_fixed BEFORE UPDATE ON visit_specialty_sections
  FOR EACH ROW EXECUTE FUNCTION keep_section_snapshot();

CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_actor_id   uuid;
  v_actor_role text;
  v_tenant_id  uuid;
  v_entity_id  uuid;
  v_action     "AuditAction";
  v_previous   jsonb;
  v_new        jsonb;
  v_row        jsonb;
  v_branch_id  uuid;
  v_support    uuid;
BEGIN
  v_actor_id := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;

  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION
      'Audit: refusing to write % on %.% with no actor bound', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING HINT = 'Bind app.current_actor_id first. Application code does this via withTenant(); '
                   'an unattended process should bind system_actor_id(). See SCHEMA-DECISIONS.md D16.',
            ERRCODE = 'raise_exception';
  END IF;

  v_support := NULLIF(current_setting('app.current_support_session_id', true), '')::uuid;
  IF v_support IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM support_sessions s WHERE s.id = v_support AND s.status = 'ACTIVE' AND s.expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'support session % is not live: no write is allowed under it', v_support
      USING ERRCODE = 'check_violation', CONSTRAINT = 'support_session_live';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action    := 'CREATE';
    v_tenant_id := NEW.tenant_id;
    v_entity_id := NEW.id;
    v_previous  := NULL;
    v_new       := to_jsonb(NEW);
  ELSIF TG_OP = 'UPDATE' THEN
    v_action    := 'UPDATE';
    v_tenant_id := NEW.tenant_id;
    v_entity_id := NEW.id;
    v_previous  := to_jsonb(OLD);
    v_new       := to_jsonb(NEW);
  ELSE
    v_action    := 'DELETE';
    v_tenant_id := OLD.tenant_id;
    v_entity_id := OLD.id;
    v_previous  := to_jsonb(OLD);
    v_new       := NULL;
  END IF;

  v_row := COALESCE(v_new, v_previous);
  IF v_row ? 'branch_id' THEN
    v_branch_id := NULLIF(v_row->>'branch_id', '')::uuid;
  ELSE
    v_branch_id := CASE TG_TABLE_NAME
      WHEN 'appointment_events'  THEN (SELECT branch_id FROM appointments       WHERE id = (v_row->>'appointment_id')::uuid)
      WHEN 'visit_revisions'     THEN (SELECT branch_id FROM visits             WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_procedures'    THEN (SELECT branch_id FROM visits             WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_specialty_sections'          THEN (SELECT branch_id FROM visits WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_specialty_section_revisions' THEN (SELECT branch_id FROM visits WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_charge_lines'  THEN (SELECT branch_id FROM visit_charges      WHERE id = (v_row->>'charge_id')::uuid)
      WHEN 'payment_adjustments' THEN (SELECT branch_id FROM payments           WHERE id = (v_row->>'payment_id')::uuid)
      WHEN 'schedule_breaks'     THEN (SELECT branch_id FROM schedule_templates WHERE id = (v_row->>'schedule_template_id')::uuid)
      WHEN 'branches'            THEN (v_row->>'id')::uuid
    END;
    v_branch_id := COALESCE(v_branch_id, NULLIF(current_setting('app.current_branch_id', true), '')::uuid);
  END IF;

  SELECT m.role::text INTO v_actor_role
  FROM memberships m
  WHERE m.tenant_id = v_tenant_id
    AND m.user_id = v_actor_id
    AND m.status = 'ACTIVE'
  LIMIT 1;

  IF v_actor_role IS NULL THEN
    v_actor_role := CASE WHEN v_actor_id = system_actor_id() THEN 'SYSTEM' ELSE 'UNKNOWN' END;
  END IF;

  INSERT INTO audit_logs (
    id, tenant_id, actor_user_id, actor_role, action,
    entity_type, entity_id, previous_state, new_state, ip_address, user_agent, created_at, branch_id, scope
  )
  VALUES (
    uuid_generate_v7(),
    v_tenant_id,
    v_actor_id,
    v_actor_role,
    v_action,
    TG_TABLE_NAME,
    v_entity_id,
    v_previous,
    v_new,
    COALESCE(NULLIF(current_setting('app.current_ip', true), ''), 'unknown'),
    COALESCE(NULLIF(current_setting('app.current_user_agent', true), ''), 'unknown'),
    now(),
    v_branch_id,
    CASE WHEN v_branch_id IS NULL THEN 'UNSCOPED' ELSE 'ONE_BRANCH' END::"AuditScope"
  );

  RETURN NULL;
END;
$$;
