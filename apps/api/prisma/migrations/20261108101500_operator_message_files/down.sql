-- Reverses 20261108101500_operator_message_files. The stored objects stay where they are: down is for a branch never deployed.
DROP FUNCTION deliver_operator_message_file(uuid);
DROP TABLE "operator_message_clinic_files";
DROP TABLE "operator_message_files";
DROP FUNCTION enforce_operator_message_file();
DROP INDEX "operator_messages_batch_id_idx";
ALTER TABLE "operator_messages" DROP COLUMN "batch_id";

DELETE FROM _prisma_migrations WHERE migration_name = '20261108101500_operator_message_files';
