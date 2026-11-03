-- Branches step 8 B (BRANCHES-DESIGN §9 B): the operator enables WhatsApp, the clinic connects it from settings, and the
-- clinic records its public links. Only an unbound (platform) session may flip the flag; switching it off ends the connection.
ALTER TABLE "tenants" ADD COLUMN "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false;
SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
UPDATE "tenants" t SET "whatsapp_enabled" = true WHERE EXISTS (SELECT 1 FROM "whatsapp_connections" c WHERE c."tenant_id" = t."id");
SELECT set_config('app.current_actor_id', '', false);

ALTER TABLE "tenants"
  ADD COLUMN "facebook_url" TEXT,
  ADD COLUMN "instagram_url" TEXT,
  ADD COLUMN "google_url" TEXT,
  ADD CONSTRAINT "tenants_social_links_https" CHECK (
    ("facebook_url" IS NULL OR ("facebook_url" ~ '^https://\S+$' AND length("facebook_url") <= 2048))
    AND ("instagram_url" IS NULL OR ("instagram_url" ~ '^https://\S+$' AND length("instagram_url") <= 2048))
    AND ("google_url" IS NULL OR ("google_url" ~ '^https://\S+$' AND length("google_url") <= 2048))
  );

-- The clinic disconnects its own number from settings (founder, 2026-11-02).
GRANT DELETE ON whatsapp_connections TO clinic_os_app;

-- Switching off ends the connection in the same statement: the row goes, the live bot credential is revoked and its
-- membership suspended, and the number is released. Definer, because the operator's unbound session sees no clinic rows.
GRANT DELETE ON whatsapp_connections TO clinic_os_definer;
CREATE POLICY definer_disconnects ON whatsapp_connections FOR DELETE TO clinic_os_definer USING (true);
CREATE POLICY definer_revokes_on_disable ON bot_credentials FOR UPDATE TO clinic_os_definer
  USING (revoked_at IS NULL) WITH CHECK (revoked_at IS NOT NULL);
GRANT UPDATE (status) ON memberships TO clinic_os_definer;
CREATE POLICY definer_suspends_bot ON memberships FOR UPDATE TO clinic_os_definer
  USING (role = 'AI_AGENT') WITH CHECK (role = 'AI_AGENT' AND status = 'SUSPENDED');

CREATE FUNCTION enforce_whatsapp_enabled_platform_only() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
BEGIN
  IF NEW.whatsapp_enabled IS DISTINCT FROM OLD.whatsapp_enabled
     AND NULLIF(current_setting('app.current_tenant_id', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'only the platform operator enables WhatsApp for a clinic'
      USING ERRCODE = 'insufficient_privilege', CONSTRAINT = 'tenants_whatsapp_enabled_platform_only';
  END IF;
  IF OLD.whatsapp_enabled AND NOT NEW.whatsapp_enabled THEN
    DELETE FROM whatsapp_connections c WHERE c.tenant_id = NEW.id;
    UPDATE memberships m SET status = 'SUSPENDED'
     WHERE m.tenant_id = NEW.id AND m.role = 'AI_AGENT' AND m.status <> 'SUSPENDED'
       AND m.id IN (SELECT b.membership_id FROM bot_credentials b WHERE b.tenant_id = NEW.id AND b.revoked_at IS NULL);
    UPDATE bot_credentials b SET revoked_at = now(), revoked_by_user_id = v_actor
     WHERE b.tenant_id = NEW.id AND b.revoked_at IS NULL;
    NEW.whatsapp_phone_number_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_whatsapp_enabled_platform_only() OWNER TO clinic_os_definer;
CREATE TRIGGER tenants_whatsapp_enabled_platform_only BEFORE UPDATE OF whatsapp_enabled ON tenants
  FOR EACH ROW EXECUTE FUNCTION enforce_whatsapp_enabled_platform_only();

CREATE FUNCTION enforce_whatsapp_connection_enabled() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = NEW.tenant_id AND t.whatsapp_enabled) THEN
    RAISE EXCEPTION 'WhatsApp is not enabled for clinic %', NEW.tenant_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'whatsapp_connections_need_enabled';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER whatsapp_connections_need_enabled BEFORE INSERT ON whatsapp_connections
  FOR EACH ROW EXECUTE FUNCTION enforce_whatsapp_connection_enabled();
