-- Reverses 20261102112400_platform_operator_message_recipients: the console's per-admin read of one operator message.
DROP FUNCTION platform_operator_message_recipients(uuid);

DELETE FROM _prisma_migrations WHERE migration_name = '20261102112400_platform_operator_message_recipients';
