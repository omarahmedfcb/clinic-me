-- ATTENDANCE-DESIGN §7 (approved, §9 Q6): per-membership grants, insert-only, a withdrawal a new row, the latest row per capability deciding.
-- Only whitelisted pairs exist, by CHECK and by the role trigger; the guard reads them through membership_capability_overrides().
CREATE TYPE "CapabilityGrantEffect" AS ENUM ('GRANT', 'REVOKE');

CREATE TABLE "membership_capability_grants" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "capability" TEXT NOT NULL,
    "effect" "CapabilityGrantEffect" NOT NULL,
    "withdrawn" BOOLEAN NOT NULL DEFAULT false,
    "set_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "membership_capability_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_capability_grants_whitelisted" CHECK (("capability", "effect") IN (('salaries.pay', 'REVOKE'::"CapabilityGrantEffect")))
);
CREATE INDEX "membership_capability_grants_membership_id_capability_created_at_idx" ON "membership_capability_grants"("membership_id", "capability", "created_at");
ALTER TABLE "membership_capability_grants" ADD CONSTRAINT "membership_capability_grants_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "membership_capability_grants" ADD CONSTRAINT "membership_capability_grants_membership_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "membership_capability_grants" ADD CONSTRAINT "membership_capability_grants_set_by_user_id_fkey" FOREIGN KEY ("set_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION enforce_capability_grant_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role "MembershipRole";
BEGIN
  SELECT role INTO v_role FROM memberships WHERE id = NEW.membership_id AND tenant_id = NEW.tenant_id;
  IF NOT (NEW.capability = 'salaries.pay' AND NEW.effect = 'REVOKE' AND v_role = 'ADMIN') THEN
    RAISE EXCEPTION 'membership_capability_grants_role: % % is not allowed on a % membership', NEW.effect, NEW.capability, coalesce(v_role::text, 'missing')
      USING ERRCODE = 'check_violation', CONSTRAINT = 'membership_capability_grants_role';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_capability_grant_role() OWNER TO clinic_os_definer;
CREATE TRIGGER membership_capability_grants_role BEFORE INSERT ON membership_capability_grants
  FOR EACH ROW EXECUTE FUNCTION enforce_capability_grant_role();

ALTER TABLE membership_capability_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_capability_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON membership_capability_grants
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON membership_capability_grants FROM clinic_os_app;
GRANT SELECT, INSERT ON membership_capability_grants TO clinic_os_app;
GRANT SELECT ON membership_capability_grants TO clinic_os_definer;
CREATE POLICY definer_reads ON membership_capability_grants FOR SELECT TO clinic_os_definer USING (true);
CREATE TRIGGER membership_capability_grants_audit AFTER INSERT OR UPDATE OR DELETE ON membership_capability_grants
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

-- The overrides in force for one membership of one user: the latest row per capability, unless it is a withdrawal.
CREATE FUNCTION membership_capability_overrides(p_user_id uuid, p_membership_id uuid)
RETURNS TABLE (capability text, effect "CapabilityGrantEffect")
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT latest.capability, latest.effect FROM (
    SELECT DISTINCT ON (g.capability) g.capability, g.effect, g.withdrawn
      FROM membership_capability_grants g
      JOIN memberships m ON m.id = g.membership_id AND m.user_id = p_user_id AND m.tenant_id = g.tenant_id
     WHERE g.membership_id = p_membership_id
     ORDER BY g.capability, g.created_at DESC, g.id DESC
  ) latest
  WHERE NOT latest.withdrawn;
$$;
ALTER FUNCTION membership_capability_overrides(uuid, uuid) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION membership_capability_overrides(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION membership_capability_overrides(uuid, uuid) TO clinic_os_app;
