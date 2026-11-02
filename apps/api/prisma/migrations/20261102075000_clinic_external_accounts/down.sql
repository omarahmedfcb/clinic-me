-- Reverses 20261102075000_clinic_external_accounts.
DROP TRIGGER "whatsapp_connections_need_enabled" ON "whatsapp_connections";
DROP FUNCTION enforce_whatsapp_connection_enabled();
DROP TRIGGER "tenants_whatsapp_enabled_platform_only" ON "tenants";
DROP FUNCTION enforce_whatsapp_enabled_platform_only();
DROP POLICY "definer_suspends_bot" ON "memberships";
REVOKE UPDATE (status) ON memberships FROM clinic_os_definer;
DROP POLICY "definer_revokes_on_disable" ON "bot_credentials";
DROP POLICY "definer_disconnects" ON "whatsapp_connections";
REVOKE DELETE ON whatsapp_connections FROM clinic_os_definer;
REVOKE DELETE ON whatsapp_connections FROM clinic_os_app;
ALTER TABLE "tenants" DROP CONSTRAINT "tenants_social_links_https";
ALTER TABLE "tenants" DROP COLUMN "google_url", DROP COLUMN "instagram_url", DROP COLUMN "facebook_url";
ALTER TABLE "tenants" DROP COLUMN "whatsapp_enabled";

DELETE FROM _prisma_migrations WHERE migration_name = '20261102075000_clinic_external_accounts';
