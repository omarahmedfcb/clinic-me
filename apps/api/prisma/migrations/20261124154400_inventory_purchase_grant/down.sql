-- Reverses 20261124154400_inventory_purchase_grant. Refuses while any purchase grant row exists, since grant rows are never deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM membership_capability_grants WHERE capability = 'inventory.purchase') THEN
    RAISE EXCEPTION 'inventory purchase grant down refused: grant rows exist';
  END IF;
END;
$$;
ALTER TABLE "membership_capability_grants" DROP CONSTRAINT "membership_capability_grants_whitelisted";
ALTER TABLE "membership_capability_grants" ADD CONSTRAINT "membership_capability_grants_whitelisted"
  CHECK (("capability", "effect") IN (('salaries.pay', 'REVOKE'::"CapabilityGrantEffect")));
CREATE OR REPLACE FUNCTION enforce_capability_grant_role() RETURNS trigger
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
