-- Ruled 2026-11-03: after each deploy the expiry pass only reports what it would suspend, pause or resume, every run, until an operator
-- confirms that deploy's report; from then it acts. One row per deployed commit; who confirmed, when and how are recorded on it.
CREATE TABLE "subscription_pass_reports" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v7(),
  "deployed_commit" TEXT NOT NULL UNIQUE,
  "reported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "report" JSONB NOT NULL,
  "confirmed_at" TIMESTAMPTZ(6),
  "confirmed_by" UUID REFERENCES "users"("id"),
  "confirmed_via" TEXT CHECK ("confirmed_via" IN ('console', 'cli')),
  CONSTRAINT "subscription_pass_reports_confirmed_whole" CHECK (
    ("confirmed_at" IS NULL) = ("confirmed_by" IS NULL) AND ("confirmed_at" IS NULL) = ("confirmed_via" IS NULL))
);
ALTER TABLE "subscription_pass_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_pass_reports" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON subscription_pass_reports TO clinic_os_definer;
CREATE POLICY definer_reads ON subscription_pass_reports FOR SELECT TO clinic_os_definer USING (true);
CREATE POLICY definer_records ON subscription_pass_reports FOR INSERT TO clinic_os_definer WITH CHECK (true);
CREATE POLICY definer_updates ON subscription_pass_reports FOR UPDATE TO clinic_os_definer USING (true) WITH CHECK (true);
GRANT SELECT ON subscription_pass_reports TO clinic_os_app;
CREATE POLICY platform_reads ON subscription_pass_reports FOR SELECT USING (is_active_platform_admin());
CREATE TRIGGER subscription_pass_reports_audit AFTER INSERT OR UPDATE OR DELETE ON subscription_pass_reports
  FOR EACH ROW EXECUTE FUNCTION audit_platform_row_change();

-- The worker's gate. Records this commit's report (rewritten only while unconfirmed and only when it changed, so the trail
-- does not grow every 30 seconds) and answers whether the operator has confirmed it. System actor only.
CREATE FUNCTION subscription_pass_gate(p_commit text, p_report jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_confirmed boolean;
BEGIN
  IF NULLIF(current_setting('app.current_actor_id', true), '')::uuid IS DISTINCT FROM system_actor_id() THEN
    RAISE EXCEPTION 'subscription_pass_gate() is for the system actor only' USING ERRCODE = '42501';
  END IF;
  INSERT INTO subscription_pass_reports (deployed_commit, report) VALUES (p_commit, p_report) ON CONFLICT (deployed_commit) DO NOTHING;
  UPDATE subscription_pass_reports SET report = p_report, reported_at = now()
   WHERE deployed_commit = p_commit AND confirmed_at IS NULL AND report IS DISTINCT FROM p_report;
  SELECT confirmed_at IS NOT NULL INTO v_confirmed FROM subscription_pass_reports WHERE deployed_commit = p_commit;
  RETURN v_confirmed;
END;
$$;
ALTER FUNCTION subscription_pass_gate(text, jsonb) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION subscription_pass_gate(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscription_pass_gate(text, jsonb) TO clinic_os_app;

-- The operator's confirmation, from the console or the CLI: an ACTIVE platform admin bound as the actor, recorded as who and how.
-- False when there is no unconfirmed report for that commit, so a second confirmation changes nothing.
CREATE FUNCTION confirm_subscription_pass(p_commit text, p_via text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = v_actor AND u.is_platform_admin AND u.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'confirm_subscription_pass() needs an active platform admin' USING ERRCODE = '42501';
  END IF;
  UPDATE subscription_pass_reports SET confirmed_at = now(), confirmed_by = v_actor, confirmed_via = p_via
   WHERE deployed_commit = p_commit AND confirmed_at IS NULL;
  RETURN FOUND;
END;
$$;
ALTER FUNCTION confirm_subscription_pass(text, text) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION confirm_subscription_pass(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION confirm_subscription_pass(text, text) TO clinic_os_app;
