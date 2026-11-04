-- From #204 (Omar): two reads for clinic-facing screens. The renewal date answers only for the caller's own active ADMIN or OWNER
-- membership (Omar's took any clinic id); the expiry check answers only whether this person's clinic expired, after their password.
CREATE OR REPLACE FUNCTION subscription_end_for_admin(p_user_id uuid, p_membership_id uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.renewal_on
  FROM memberships m JOIN platform_clinic_files f ON f.tenant_id = m.tenant_id
  WHERE m.id = p_membership_id AND m.user_id = p_user_id AND m.status = 'ACTIVE' AND m.role IN ('ADMIN', 'OWNER');
$$;
REVOKE ALL ON FUNCTION subscription_end_for_admin(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscription_end_for_admin(uuid, uuid) TO clinic_os_app;
ALTER FUNCTION subscription_end_for_admin(uuid, uuid) OWNER TO clinic_os_definer;

CREATE OR REPLACE FUNCTION user_has_expired_subscription(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships m JOIN tenants t ON t.id = m.tenant_id
    WHERE m.user_id = p_user_id AND m.status = 'ACTIVE' AND t.status = 'SUSPENDED' AND t.suspension_reason = 'SUBSCRIPTION_EXPIRED');
$$;
REVOKE ALL ON FUNCTION user_has_expired_subscription(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION user_has_expired_subscription(uuid) TO clinic_os_app;
ALTER FUNCTION user_has_expired_subscription(uuid) OWNER TO clinic_os_definer;
