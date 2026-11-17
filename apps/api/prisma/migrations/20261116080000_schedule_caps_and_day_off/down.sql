-- Reverses 20261116080000_schedule_caps_and_day_off. Postgres cannot drop an enum value, so the two NotificationKind values stay;
-- the up re-adds them with IF NOT EXISTS. Refuses, by the restored check, while a confirmation or day-off intent exists.
DROP TABLE "doctor_service_caps";
DROP INDEX "appointments_pending_approval_idx";
ALTER TABLE "appointments" DROP COLUMN "pending_approval_since";
ALTER TABLE outbound_message_intents DROP CONSTRAINT outbound_message_intents_kind_known;
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_kind_known
    CHECK (kind IN ('APPOINTMENT_REMINDER', 'REMINDER_AUTO_CANCELLED', 'CALL_IN', 'VISIT_DOCUMENTS', 'VACCINE_DUE'));

DELETE FROM _prisma_migrations WHERE migration_name = '20261116080000_schedule_caps_and_day_off';
