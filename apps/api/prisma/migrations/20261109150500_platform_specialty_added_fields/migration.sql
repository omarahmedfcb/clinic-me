-- Release F6 (docs/TEMPLATES-DESIGN.md §8): per specialty, the fields doctors added to their own copies, counted, for improving
-- the defaults. Labels and counts only, a label shown once two doctors added it (ruled 2026-11-03); never a value, visit or name.
GRANT SELECT ON doctor_section_templates TO clinic_os_definer;
CREATE POLICY definer_reads ON doctor_section_templates FOR SELECT TO clinic_os_definer USING (true);

CREATE FUNCTION platform_specialty_added_fields()
RETURNS TABLE (code text, label text, field_type text, doctors integer, clinics integer)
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
    RAISE EXCEPTION 'platform_specialty_added_fields() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_specialty_added_fields() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT c.code, min(btrim(f.value->>'label')), f.value->>'type',
         count(DISTINCT c.doctor_id)::int, count(DISTINCT c.tenant_id)::int
    FROM doctor_section_templates c
    CROSS JOIN LATERAL jsonb_array_elements(c.fields) AS f(value)
   WHERE f.value->>'source' = 'own'
   GROUP BY c.code, lower(btrim(f.value->>'label')), f.value->>'type'
  HAVING count(DISTINCT c.doctor_id) >= 2
   ORDER BY c.code, count(DISTINCT c.doctor_id) DESC, min(btrim(f.value->>'label'));
END;
$$;
REVOKE ALL ON FUNCTION platform_specialty_added_fields() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_specialty_added_fields() TO clinic_os_app;
ALTER FUNCTION platform_specialty_added_fields() OWNER TO clinic_os_definer;
