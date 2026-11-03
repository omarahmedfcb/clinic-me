-- Branches step 9: the console's read of one clinic's branch limit, without binding the clinic's tenant. Two
-- platform_branch_limit_graces()-shaped functions: the clinic's branches with the admin's choice, and the limit's history.

GRANT SELECT ON branch_limit_changes, branch_grace_choices TO clinic_os_definer;
CREATE POLICY definer_reads ON branch_limit_changes FOR SELECT TO clinic_os_definer USING (true);
CREATE POLICY definer_reads ON branch_grace_choices FOR SELECT TO clinic_os_definer USING (true);

CREATE FUNCTION platform_clinic_branches(p_tenant_id uuid)
RETURNS TABLE (id uuid, name text, status "BranchStatus", is_default boolean, chosen boolean)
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
    RAISE EXCEPTION 'platform_clinic_branches() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_clinic_branches() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT b.id, b.name, b.status, b.is_default,
         EXISTS (SELECT 1 FROM branch_grace_choices c JOIN branch_limit_graces g ON g.id = c.grace_id
                  WHERE c.branch_id = b.id AND g.status IN ('OPEN', 'DEFERRED'))
    FROM branches b
   WHERE b.tenant_id = p_tenant_id
   ORDER BY b.is_default DESC, b.created_at;
END;
$$;
REVOKE ALL ON FUNCTION platform_clinic_branches(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_clinic_branches(uuid) TO clinic_os_app;
ALTER FUNCTION platform_clinic_branches(uuid) OWNER TO clinic_os_definer;

CREATE FUNCTION platform_branch_limit_changes(p_tenant_id uuid)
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
    RAISE EXCEPTION 'platform_branch_limit_changes() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_branch_limit_changes() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT l.id, l.previous_limit, l.new_limit, l.reason, u.full_name, l.changed_at
    FROM branch_limit_changes l
    JOIN users u ON u.id = l.changed_by
   WHERE l.tenant_id = p_tenant_id
   ORDER BY l.changed_at DESC, l.id DESC;
END;
$$;
REVOKE ALL ON FUNCTION platform_branch_limit_changes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_branch_limit_changes(uuid) TO clinic_os_app;
ALTER FUNCTION platform_branch_limit_changes(uuid) OWNER TO clinic_os_definer;
