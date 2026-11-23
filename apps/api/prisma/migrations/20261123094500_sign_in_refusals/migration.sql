-- The #317 incident (2026-11-23): every refused sign-in is recorded, never its password, one row per clinic the typed account belongs to
-- (none: one row with no clinic), audited by the trigger, written only through record_sign_in_refusal(); the owner reads it in the audit log.
CREATE TYPE "SignInRefusalReason" AS ENUM ('WRONG_PASSWORD', 'UNKNOWN_ACCOUNT', 'ACCOUNT_INACTIVE', 'NO_ACTIVE_MEMBERSHIP', 'SUBSCRIPTION_EXPIRED', 'THROTTLED');

CREATE TABLE "sign_in_refusals" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "user_id" UUID,
    "identifier" TEXT NOT NULL,
    "reason_class" "SignInRefusalReason" NOT NULL,
    "ip_address" TEXT NOT NULL,
    "user_agent" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sign_in_refusals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sign_in_refusals_bounded" CHECK (char_length("identifier") <= 120 AND char_length("user_agent") <= 300 AND char_length("ip_address") <= 64)
);
CREATE INDEX "sign_in_refusals_tenant_id_created_at_idx" ON "sign_in_refusals"("tenant_id", "created_at");
ALTER TABLE "sign_in_refusals" ADD CONSTRAINT "sign_in_refusals_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sign_in_refusals" ADD CONSTRAINT "sign_in_refusals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE sign_in_refusals ENABLE ROW LEVEL SECURITY;
ALTER TABLE sign_in_refusals FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sign_in_refusals
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE ALL ON sign_in_refusals FROM clinic_os_app;
CREATE TRIGGER sign_in_refusals_audit AFTER INSERT OR UPDATE OR DELETE ON sign_in_refusals FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE FUNCTION record_sign_in_refusal(p_user_id uuid, p_identifier text, p_ip text, p_user_agent text, p_reason "SignInRefusalReason")
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor text := current_setting('app.current_actor_id', true);
  v_ip text := current_setting('app.current_ip', true);
  v_ua text := current_setting('app.current_user_agent', true);
  v_identifier text := left(coalesce(p_identifier, ''), 120);
  v_address text := left(coalesce(NULLIF(p_ip, ''), 'unknown'), 64);
  v_agent text := left(coalesce(NULLIF(p_user_agent, ''), 'unknown'), 300);
BEGIN
  PERFORM set_config('app.current_actor_id', system_actor_id()::text, true);
  PERFORM set_config('app.current_ip', v_address, true);
  PERFORM set_config('app.current_user_agent', v_agent, true);
  INSERT INTO sign_in_refusals (tenant_id, user_id, identifier, reason_class, ip_address, user_agent)
  SELECT DISTINCT m.tenant_id, p_user_id, v_identifier, p_reason, v_address, v_agent FROM memberships m WHERE m.user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO sign_in_refusals (tenant_id, user_id, identifier, reason_class, ip_address, user_agent)
    VALUES (NULL, p_user_id, v_identifier, p_reason, v_address, v_agent);
  END IF;
  PERFORM set_config('app.current_actor_id', COALESCE(v_actor, ''), true);
  PERFORM set_config('app.current_ip', COALESCE(v_ip, ''), true);
  PERFORM set_config('app.current_user_agent', COALESCE(v_ua, ''), true);
END;
$$;
GRANT INSERT ON sign_in_refusals TO clinic_os_definer;
CREATE POLICY definer_writes ON sign_in_refusals FOR INSERT TO clinic_os_definer WITH CHECK (true);
ALTER FUNCTION record_sign_in_refusal(uuid, text, text, text, "SignInRefusalReason") OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION record_sign_in_refusal(uuid, text, text, text, "SignInRefusalReason") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_sign_in_refusal(uuid, text, text, text, "SignInRefusalReason") TO clinic_os_app;
