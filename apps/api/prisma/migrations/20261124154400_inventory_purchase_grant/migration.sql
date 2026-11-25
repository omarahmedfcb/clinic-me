-- INVENTORY-DESIGN §7, §9 Q6: the receptionist's purchase grant joins the whitelist of the grant layer attendance built; the CHECK and
-- the role trigger hold the same two pairs, and nothing else can be granted or revoked.
ALTER TABLE "membership_capability_grants" DROP CONSTRAINT "membership_capability_grants_whitelisted";
ALTER TABLE "membership_capability_grants" ADD CONSTRAINT "membership_capability_grants_whitelisted"
  CHECK (("capability", "effect") IN (('salaries.pay', 'REVOKE'::"CapabilityGrantEffect"), ('inventory.purchase', 'GRANT'::"CapabilityGrantEffect")));

CREATE OR REPLACE FUNCTION enforce_capability_grant_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role "MembershipRole";
BEGIN
  SELECT role INTO v_role FROM memberships WHERE id = NEW.membership_id AND tenant_id = NEW.tenant_id;
  IF NOT ((NEW.capability = 'salaries.pay' AND NEW.effect = 'REVOKE' AND v_role = 'ADMIN')
       OR (NEW.capability = 'inventory.purchase' AND NEW.effect = 'GRANT' AND v_role = 'RECEPTIONIST')) THEN
    RAISE EXCEPTION 'membership_capability_grants_role: % % is not allowed on a % membership', NEW.effect, NEW.capability, coalesce(v_role::text, 'missing')
      USING ERRCODE = 'check_violation', CONSTRAINT = 'membership_capability_grants_role';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_capability_grant_role() OWNER TO clinic_os_definer;
