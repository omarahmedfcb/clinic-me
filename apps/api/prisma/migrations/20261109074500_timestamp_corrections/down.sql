-- Reverses 20261109074500_timestamp_corrections. Only for a branch never deployed: on a corrected server this record is history.
DROP TABLE "timestamp_corrections";

DELETE FROM _prisma_migrations WHERE migration_name = '20261109074500_timestamp_corrections';
