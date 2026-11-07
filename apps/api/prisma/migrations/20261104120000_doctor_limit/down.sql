-- Reverses 20261104120000_doctor_limit. The history and requests go with their tables: down is for a branch never deployed.
ALTER TABLE "platform_clinic_files"
  DROP CONSTRAINT "platform_clinic_files_city_not_blank",
  DROP CONSTRAINT "platform_clinic_files_ai_scribe_hours_cap_not_negative",
  DROP CONSTRAINT "platform_clinic_files_storage_cap_mb_not_negative",
  DROP COLUMN "ai_scribe_hours_cap",
  DROP COLUMN "storage_cap_mb",
  DROP COLUMN "city";
DROP FUNCTION platform_active_doctors(uuid);
DROP FUNCTION platform_doctor_limit_changes(uuid);
DROP FUNCTION platform_doctor_limit_requests();
DROP TABLE "doctor_limit_requests";
DROP TYPE "DoctorLimitRequestStatus";
DROP TRIGGER "doctors_within_max_doctors" ON "doctors";
DROP FUNCTION enforce_doctor_limit();
DROP TABLE "doctor_limit_changes";
ALTER TABLE "tenants" DROP CONSTRAINT "tenants_max_doctors_at_least_one";
ALTER TABLE "tenants" DROP COLUMN "max_doctors";

DELETE FROM _prisma_migrations WHERE migration_name = '20261104120000_doctor_limit';
