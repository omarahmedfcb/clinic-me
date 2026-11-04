-- Release item B (ACCOUNTS-DESIGN rule 5): a clinic admin may change a person's phone only when this clinic is their only one.
-- The phone is their login everywhere, so the check spans tenants; true for any person not of this clinic, so it answers nothing else.
CREATE FUNCTION person_shared_beyond_clinic(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
           SELECT 1 FROM memberships m
           WHERE m.user_id = p_user_id AND m.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      OR EXISTS (
           SELECT 1 FROM memberships m
           WHERE m.user_id = p_user_id AND m.tenant_id <> NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      OR EXISTS (SELECT 1 FROM users u WHERE u.id = p_user_id AND u.is_platform_admin);
$$;
ALTER FUNCTION person_shared_beyond_clinic(uuid) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION person_shared_beyond_clinic(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION person_shared_beyond_clinic(uuid) TO clinic_os_app;
