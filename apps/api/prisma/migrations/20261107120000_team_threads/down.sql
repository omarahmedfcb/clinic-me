-- Reverses 20261107120000_team_threads. The threads go with their tables: down is for a branch never deployed.
DROP FUNCTION platform_team_close(uuid);
DROP FUNCTION platform_team_reply(uuid, text);
DROP FUNCTION platform_team_thread_messages(uuid);
DROP FUNCTION platform_team_threads();
DROP FUNCTION team_thread_state(uuid);
DROP TABLE "team_thread_reads";
DROP TABLE "team_thread_closures";
DROP TABLE "team_thread_messages";
DROP TABLE "team_threads";
DROP FUNCTION enforce_team_author();
DROP TYPE "TeamSide";

DELETE FROM _prisma_migrations WHERE migration_name = '20261107120000_team_threads';
