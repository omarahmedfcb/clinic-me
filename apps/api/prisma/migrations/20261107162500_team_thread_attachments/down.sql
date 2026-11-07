-- Reverses 20261107162500_team_thread_attachments. The stored objects stay where they are: down is for a branch never deployed.
DROP FUNCTION platform_team_attachments(uuid);
DROP FUNCTION platform_team_attach(uuid, uuid, uuid, text, text, integer, text);
DROP TABLE "team_thread_attachments";
DROP FUNCTION enforce_team_attachment_author();

DELETE FROM _prisma_migrations WHERE migration_name = '20261107162500_team_thread_attachments';
