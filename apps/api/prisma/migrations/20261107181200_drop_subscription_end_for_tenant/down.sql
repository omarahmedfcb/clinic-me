-- Reverses 20261107181200_drop_subscription_end_for_tenant: restores the function exactly as 20261030100000 created it.
CREATE OR REPLACE FUNCTION subscription_end_for_tenant(p_tenant_id uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT f.renewal_on FROM platform_clinic_files f WHERE f.tenant_id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION subscription_end_for_tenant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscription_end_for_tenant(uuid) TO clinic_os_app;
ALTER FUNCTION subscription_end_for_tenant(uuid) OWNER TO clinic_os_definer;

DELETE FROM _prisma_migrations WHERE migration_name = '20261107181200_drop_subscription_end_for_tenant';
