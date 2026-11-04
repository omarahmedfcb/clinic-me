-- From #204 (Omar): every clinic's range for the expiry worker, system actor only. CREATE OR REPLACE, as the live server may
-- already hold Omar's same function; a legacy file with a last day and no start reads as started on the clinic's creation day.

GRANT SELECT ON platform_clinic_files TO clinic_os_definer;
DROP POLICY IF EXISTS definer_reads ON platform_clinic_files;
CREATE POLICY definer_reads ON platform_clinic_files FOR SELECT TO clinic_os_definer USING (true);

CREATE OR REPLACE FUNCTION subscription_ranges_for_worker()
RETURNS TABLE (
  tenant_id uuid,
  starts_on text,
  ends_on text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
BEGIN
  v_actor_id := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  IF v_actor_id IS NULL OR v_actor_id IS DISTINCT FROM system_actor_id() THEN
    RAISE EXCEPTION 'subscription_ranges_for_worker() is for the system actor only'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    f.tenant_id,
    COALESCE(f.subscription_starts_on, LEAST(t.created_at::date, f.renewal_on))::text,
    f.renewal_on::text
  FROM platform_clinic_files f
  JOIN tenants t ON t.id = f.tenant_id
  WHERE f.renewal_on IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION subscription_ranges_for_worker() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscription_ranges_for_worker() TO clinic_os_app;
ALTER FUNCTION subscription_ranges_for_worker() OWNER TO clinic_os_definer;

COMMENT ON FUNCTION subscription_ranges_for_worker() IS
  'Every clinic''s subscription range as YYYY-MM-DD text, for the outbound worker. System actor only.';
