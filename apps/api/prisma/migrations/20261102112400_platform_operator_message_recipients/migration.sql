-- Branches step 9 B: the console's per-admin view of one operator message — which admin of which clinic received a copy,
-- when, and whether they have read it. platform_operator_messages()-shaped; the console binds no tenant to read.

CREATE FUNCTION platform_operator_message_recipients(p_message_id uuid)
RETURNS TABLE (id uuid, tenant_id uuid, clinic_name text, admin_name text, sent_at timestamptz, read_at timestamptz)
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
    RAISE EXCEPTION 'platform_operator_message_recipients() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_operator_message_recipients() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT r.id, r.tenant_id, t.name, u.full_name, r.sent_at, d.read_at
    FROM operator_message_recipients r
    JOIN tenants t ON t.id = r.tenant_id
    JOIN users u ON u.id = r.user_id
    LEFT JOIN operator_message_reads d ON d.recipient_id = r.id
   WHERE r.message_id = p_message_id
   ORDER BY t.name, u.full_name;
END;
$$;
REVOKE ALL ON FUNCTION platform_operator_message_recipients(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_operator_message_recipients(uuid) TO clinic_os_app;
ALTER FUNCTION platform_operator_message_recipients(uuid) OWNER TO clinic_os_definer;
