-- Reverses 20261103074500_tenant_bot_paused. The flag is derived from the range on every pass, so nothing is lost.
ALTER TABLE "tenants" DROP COLUMN "bot_paused";

DELETE FROM _prisma_migrations WHERE migration_name = '20261103074500_tenant_bot_paused';
