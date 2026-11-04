-- Release item D: a doctor record may attach to a DOCTOR, ADMIN or OWNER membership, never to reception or the bot; the
-- permission guard asks this function, fresh on each request, whether a membership practises, before any tenant is bound.
CREATE FUNCTION membership_practising_doctor(p_user_id uuid, p_membership_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id
  FROM memberships m
  JOIN tenants t ON t.id = m.tenant_id
  JOIN doctors d ON d.membership_id = m.id
  WHERE m.user_id = p_user_id AND m.id = p_membership_id
    AND m.role IN ('ADMIN', 'OWNER') AND m.status = 'ACTIVE' AND t.status = 'ACTIVE' AND d.is_active;
$$;
ALTER FUNCTION membership_practising_doctor(uuid, uuid) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION membership_practising_doctor(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION membership_practising_doctor(uuid, uuid) TO clinic_os_app;

CREATE FUNCTION enforce_doctor_membership_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role "MembershipRole";
BEGIN
  IF TG_TABLE_NAME = 'doctors' THEN
    SELECT role INTO v_role FROM memberships WHERE id = NEW.membership_id;
  ELSIF EXISTS (SELECT 1 FROM doctors WHERE membership_id = NEW.id) THEN
    v_role := NEW.role;
  ELSE
    RETURN NEW;
  END IF;
  IF v_role NOT IN ('DOCTOR', 'ADMIN', 'OWNER') THEN
    RAISE EXCEPTION 'A doctor record belongs to a DOCTOR, ADMIN or OWNER membership, not %', v_role
      USING ERRCODE = 'check_violation', CONSTRAINT = 'doctor_membership_role';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_doctor_membership_role() OWNER TO clinic_os_definer;

CREATE TRIGGER doctors_membership_role BEFORE INSERT OR UPDATE OF membership_id ON doctors
  FOR EACH ROW EXECUTE FUNCTION enforce_doctor_membership_role();
CREATE TRIGGER memberships_doctor_role BEFORE UPDATE OF role ON memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_doctor_membership_role();
