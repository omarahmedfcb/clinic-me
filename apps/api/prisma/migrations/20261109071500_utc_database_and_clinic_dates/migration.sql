-- Ruled 2026-11-09. Prisma's adapter stores and reads timestamptz correctly only in a UTC session, so the database's
-- sessions are UTC; and every business date the database computes names the clinic's zone instead of the session's.

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
END
$$;

-- The one platform-wide zone, for counts that belong to no single clinic.
CREATE FUNCTION platform_time_zone() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'Africa/Cairo'::text $$;
GRANT EXECUTE ON FUNCTION platform_time_zone() TO clinic_os_app, clinic_os_definer;

-- A receipt's date is the day it was paid in the clinic's own zone.
CREATE OR REPLACE FUNCTION allocate_receipt_number() RETURNS TRIGGER AS $$
BEGIN
  NEW.branch_id := COALESCE(
    NEW.branch_id,
    (SELECT c.branch_id FROM visit_charges c WHERE c.id = NEW.charge_id),
    (SELECT v.branch_id FROM visits v WHERE v.id = NEW.visit_id),
    (SELECT a.branch_id FROM appointments a WHERE a.id = NEW.appointment_id)
  );

  IF NEW.branch_id IS NULL THEN
    RAISE EXCEPTION 'A receipt names no charge, visit or appointment, and no branch: there is no branch to number it in.';
  END IF;

  IF NEW.receipt_number IS NULL THEN
    UPDATE branches
       SET next_receipt_number = next_receipt_number + 1
     WHERE id = NEW.branch_id AND tenant_id = NEW.tenant_id
    RETURNING next_receipt_number - 1 INTO NEW.receipt_number;
  END IF;

  IF NEW.receipt_number IS NULL THEN
    RAISE EXCEPTION 'No branch row to allocate a receipt number from: %', NEW.branch_id;
  END IF;

  IF NEW.receipt_date IS NULL THEN
    NEW.receipt_date := (COALESCE(NEW.paid_at, now()) AT TIME ZONE (SELECT t.timezone FROM tenants t WHERE t.id = NEW.tenant_id))::date;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A contract is current on the clinic's own today.
CREATE OR REPLACE FUNCTION enforce_support_access_contract() RETURNS trigger AS $$
BEGIN
  IF NEW.support_access_enabled AND (TG_OP = 'INSERT' OR NOT OLD.support_access_enabled) THEN
    IF NOT EXISTS (
      SELECT 1 FROM platform_clinic_contracts c
       WHERE c.tenant_id = NEW.id AND c.data_processor_clause
         AND c.starts_on <= (now() AT TIME ZONE NEW.timezone)::date
         AND c.ends_on >= (now() AT TIME ZONE NEW.timezone)::date
    ) THEN
      RAISE EXCEPTION 'support access needs a current contract with the data-processor clause'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'tenants_support_access_needs_clause';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- The console's "this month" starts at midnight on the 1st in the platform's zone.
CREATE OR REPLACE FUNCTION platform_clinic_counts()
RETURNS TABLE (
  tenant_id uuid,
  patients integer,
  doctors integer,
  staff integer,
  appointments_this_month integer,
  last_activity timestamptz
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
    RAISE EXCEPTION 'platform_clinic_counts() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.',
            ERRCODE = 'raise_exception';
  END IF;

  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin
  FROM users u WHERE u.id = v_actor_id;

  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_clinic_counts() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT t.id,
         (SELECT count(*)::int FROM patients p WHERE p.tenant_id = t.id),
         (SELECT count(*)::int FROM doctors d WHERE d.tenant_id = t.id),
         (SELECT count(*)::int FROM memberships m WHERE m.tenant_id = t.id AND m.status = 'ACTIVE'),
         (SELECT count(*)::int FROM appointments a
           WHERE a.tenant_id = t.id
             AND a.scheduled_start >= (date_trunc('month', now() AT TIME ZONE platform_time_zone()) AT TIME ZONE platform_time_zone())),
         (SELECT max(a.scheduled_start) FROM appointments a WHERE a.tenant_id = t.id)
    FROM tenants t;
END;
$$;
