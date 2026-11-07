-- G1b: the facts the operator's clinic list filters on, per clinic and across clinics: counts, a flag, and fixed specialty
-- codes. platform_clinic_counts()' shape: a return type of integers, a boolean and codes, so nothing can widen into a record.

GRANT SELECT ON doctor_specialties TO clinic_os_definer;
CREATE POLICY definer_reads ON doctor_specialties FOR SELECT TO clinic_os_definer USING (true);

CREATE FUNCTION platform_clinic_list_facts()
RETURNS TABLE (tenant_id uuid, active_doctors integer, active_branches integer, whatsapp_connected boolean, specialties text[])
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
    RAISE EXCEPTION 'platform_clinic_list_facts() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_clinic_list_facts() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT t.id,
         (SELECT count(*)::int FROM doctors d WHERE d.tenant_id = t.id AND d.is_active),
         (SELECT count(*)::int FROM branches b WHERE b.tenant_id = t.id AND b.status = 'ACTIVE'),
         EXISTS (SELECT 1 FROM whatsapp_connections w WHERE w.tenant_id = t.id AND w.status = 'ACTIVE'),
         COALESCE((SELECT array_agg(DISTINCT s.code ORDER BY s.code)
                     FROM doctor_specialties s JOIN doctors d ON d.id = s.doctor_id
                    WHERE s.tenant_id = t.id AND d.is_active), ARRAY[]::text[])
    FROM tenants t;
END;
$$;
REVOKE ALL ON FUNCTION platform_clinic_list_facts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_clinic_list_facts() TO clinic_os_app;
ALTER FUNCTION platform_clinic_list_facts() OWNER TO clinic_os_definer;
