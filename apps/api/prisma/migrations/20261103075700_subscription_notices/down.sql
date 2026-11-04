-- Reverses 20261103075700_subscription_notices.
DROP FUNCTION user_has_expired_subscription(uuid);
DROP FUNCTION subscription_end_for_admin(uuid, uuid);

DELETE FROM _prisma_migrations WHERE migration_name = '20261103075700_subscription_notices';
