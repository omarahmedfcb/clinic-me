-- G1a: the commercial model on the clinic's file. The allowed doctor count is enforced like max_branches (every change
-- kept, the database refusing a doctor becoming active past it), a clinic may ask to raise it, and the file holds the caps.

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user)
     AND EXISTS (SELECT 1 FROM pg_stat_user_tables WHERE relname = 'tenants' AND n_live_tup > 0) THEN
    RAISE EXCEPTION 'doctor limit migration: % cannot see clinics through RLS, so the backfill would touch nothing. Run it as the migration superuser.', current_user;
  END IF;
END $$;

SELECT set_config('app.current_actor_id', system_actor_id()::text, false),
       set_config('app.current_user_agent', 'migration:20261104120000_doctor_limit', false);

-- Ruled 2026-11-03: any active doctor record counts, and a clinic starts at the doctors it already has, never fewer.
ALTER TABLE "tenants" ADD COLUMN "max_doctors" INTEGER;
UPDATE "tenants" t
   SET "max_doctors" = GREATEST(1, (SELECT count(*) FROM "doctors" d WHERE d."tenant_id" = t."id" AND d."is_active"));
ALTER TABLE "tenants"
  ALTER COLUMN "max_doctors" SET NOT NULL,
  ALTER COLUMN "max_doctors" SET DEFAULT 1,
  ADD CONSTRAINT "tenants_max_doctors_at_least_one" CHECK ("max_doctors" >= 1);

CREATE TABLE "doctor_limit_changes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "previous_limit" INTEGER NOT NULL,
    "new_limit" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_limit_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doctor_limit_changes_is_a_change" CHECK ("previous_limit" <> "new_limit"),
    CONSTRAINT "doctor_limit_changes_new_limit_at_least_one" CHECK ("new_limit" >= 1),
    CONSTRAINT "doctor_limit_changes_reason_present" CHECK (btrim("reason") <> '')
);
CREATE INDEX "doctor_limit_changes_tenant_id_changed_at_idx" ON "doctor_limit_changes"("tenant_id", "changed_at");
ALTER TABLE "doctor_limit_changes" ADD CONSTRAINT "doctor_limit_changes_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_limit_changes" ADD CONSTRAINT "doctor_limit_changes_changed_by_fkey"
    FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE doctor_limit_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_limit_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doctor_limit_changes
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON doctor_limit_changes TO clinic_os_app;
CREATE TRIGGER doctor_limit_changes_audit AFTER INSERT OR UPDATE OR DELETE ON doctor_limit_changes
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER doctor_limit_changes_append_only BEFORE UPDATE OR DELETE ON doctor_limit_changes
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- A doctor becoming active (created active, or reactivated) is refused past the limit, under the clinic's row lock so
-- two at once cannot both see room for one. Lowering the limit refuses nothing (ruled 2026-11-04).
CREATE FUNCTION enforce_doctor_limit() RETURNS trigger AS $$
DECLARE
  v_limit integer;
  v_active integer;
BEGIN
  IF NOT NEW.is_active OR (TG_OP = 'UPDATE' AND OLD.is_active) THEN
    RETURN NEW;
  END IF;
  SELECT max_doctors INTO v_limit FROM tenants WHERE id = NEW.tenant_id FOR UPDATE;
  SELECT count(*) INTO v_active FROM doctors WHERE tenant_id = NEW.tenant_id AND is_active AND id <> NEW.id;
  IF v_active >= v_limit THEN
    RAISE EXCEPTION 'doctor limit reached: the clinic has % active doctors and is allowed %', v_active, v_limit
      USING ERRCODE = 'check_violation', CONSTRAINT = 'doctors_within_max_doctors';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER doctors_within_max_doctors BEFORE INSERT OR UPDATE OF is_active ON doctors
  FOR EACH ROW EXECUTE FUNCTION enforce_doctor_limit();

-- The clinic's request to raise its doctor limit: branch_requests' final shape, one pending at a time. Its own status type,
-- so reversing the branches feature never has to reach into doctor requests.
CREATE TYPE "DoctorLimitRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');
CREATE TABLE "doctor_limit_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "status" "DoctorLimitRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requested_limit" INTEGER NOT NULL,
    "note" TEXT,
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decision_reason" TEXT,
    "limit_change_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "doctor_limit_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doctor_limit_requests_requested_limit_at_least_two" CHECK ("requested_limit" >= 2),
    CONSTRAINT "doctor_limit_requests_decided_iff_not_pending" CHECK (("status" = 'PENDING') = ("decided_by" IS NULL)),
    CONSTRAINT "doctor_limit_requests_decided_at_with_decider" CHECK (("decided_by" IS NULL) = ("decided_at" IS NULL)),
    CONSTRAINT "doctor_limit_requests_rejection_has_reason" CHECK ("status" <> 'REJECTED' OR "decision_reason" IS NOT NULL),
    CONSTRAINT "doctor_limit_requests_approval_names_limit_change" CHECK (("status" = 'APPROVED') = ("limit_change_id" IS NOT NULL))
);
CREATE INDEX "doctor_limit_requests_tenant_id_status_idx" ON "doctor_limit_requests"("tenant_id", "status");
CREATE UNIQUE INDEX "doctor_limit_requests_one_pending_per_tenant" ON "doctor_limit_requests"("tenant_id") WHERE "status" = 'PENDING';
ALTER TABLE "doctor_limit_requests" ADD CONSTRAINT "doctor_limit_requests_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_limit_requests" ADD CONSTRAINT "doctor_limit_requests_requested_by_fkey"
    FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_limit_requests" ADD CONSTRAINT "doctor_limit_requests_decided_by_fkey"
    FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "doctor_limit_requests" ADD CONSTRAINT "doctor_limit_requests_limit_change_id_fkey"
    FOREIGN KEY ("limit_change_id") REFERENCES "doctor_limit_changes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE doctor_limit_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_limit_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doctor_limit_requests
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON doctor_limit_requests TO clinic_os_app;
CREATE TRIGGER doctor_limit_requests_audit AFTER INSERT OR UPDATE OR DELETE ON doctor_limit_requests
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

GRANT SELECT ON doctor_limit_requests TO clinic_os_definer;
CREATE POLICY definer_reads ON doctor_limit_requests FOR SELECT TO clinic_os_definer USING (true);

-- The operator's queue reads across clinics: platform_branch_requests()' shape exactly.
CREATE FUNCTION platform_doctor_limit_requests()
RETURNS TABLE (
  id uuid,
  tenant_id uuid,
  clinic_name text,
  status "DoctorLimitRequestStatus",
  requested_limit integer,
  current_limit integer,
  active_doctors integer,
  note text,
  requested_by_name text,
  created_at timestamptz,
  decided_at timestamptz,
  decision_reason text
)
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
    RAISE EXCEPTION 'platform_doctor_limit_requests() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_doctor_limit_requests() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT r.id, r.tenant_id, t.name, r.status, r.requested_limit, t.max_doctors,
         (SELECT count(*)::int FROM doctors d WHERE d.tenant_id = r.tenant_id AND d.is_active),
         r.note, u.full_name, r.created_at, r.decided_at, r.decision_reason
    FROM doctor_limit_requests r
    JOIN tenants t ON t.id = r.tenant_id
    JOIN users u ON u.id = r.requested_by
   ORDER BY (r.status = 'PENDING') DESC, r.created_at;
END;
$$;

REVOKE ALL ON FUNCTION platform_doctor_limit_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_doctor_limit_requests() TO clinic_os_app;
ALTER FUNCTION platform_doctor_limit_requests() OWNER TO clinic_os_definer;

-- One clinic's limit history and its active doctors, as the operator reads them: platform_branch_limit_changes()' shape.
CREATE FUNCTION platform_doctor_limit_changes(p_tenant_id uuid)
RETURNS TABLE (id uuid, previous_limit integer, new_limit integer, reason text, changed_by_name text, changed_at timestamptz)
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
    RAISE EXCEPTION 'platform_doctor_limit_changes() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_doctor_limit_changes() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT l.id, l.previous_limit, l.new_limit, l.reason, u.full_name, l.changed_at
    FROM doctor_limit_changes l
    JOIN users u ON u.id = l.changed_by
   WHERE l.tenant_id = p_tenant_id
   ORDER BY l.changed_at DESC, l.id DESC;
END;
$$;
REVOKE ALL ON FUNCTION platform_doctor_limit_changes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_doctor_limit_changes(uuid) TO clinic_os_app;
GRANT SELECT ON doctor_limit_changes TO clinic_os_definer;
CREATE POLICY definer_reads ON doctor_limit_changes FOR SELECT TO clinic_os_definer USING (true);
ALTER FUNCTION platform_doctor_limit_changes(uuid) OWNER TO clinic_os_definer;

CREATE FUNCTION platform_active_doctors(p_tenant_id uuid)
RETURNS integer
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
    RAISE EXCEPTION 'platform_active_doctors() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_active_doctors() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (SELECT count(*)::int FROM doctors d WHERE d.tenant_id = p_tenant_id AND d.is_active);
END;
$$;
REVOKE ALL ON FUNCTION platform_active_doctors(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_active_doctors(uuid) TO clinic_os_app;
ALTER FUNCTION platform_active_doctors(uuid) OWNER TO clinic_os_definer;

-- The file's commercial fields. The caps are the operator's numbers per clinic; PRICING.md §4 has not ruled defaults.
ALTER TABLE "platform_clinic_files"
  ADD COLUMN "city" TEXT,
  ADD COLUMN "storage_cap_mb" INTEGER,
  ADD COLUMN "ai_scribe_hours_cap" INTEGER,
  ADD CONSTRAINT "platform_clinic_files_storage_cap_mb_not_negative" CHECK ("storage_cap_mb" >= 0),
  ADD CONSTRAINT "platform_clinic_files_ai_scribe_hours_cap_not_negative" CHECK ("ai_scribe_hours_cap" >= 0),
  ADD CONSTRAINT "platform_clinic_files_city_not_blank" CHECK (btrim("city") <> '');

SELECT set_config('app.current_actor_id', '', false),
       set_config('app.current_user_agent', '', false);
