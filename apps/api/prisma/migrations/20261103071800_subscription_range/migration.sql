-- From #204 (Omar): the subscription becomes a range, a first working day beside the last one (`renewal_on`), both inclusive in the
-- clinic's own timezone. Idempotent, because Omar's 20261030100500 may already have added the same column on the live server.
ALTER TABLE "platform_clinic_files" ADD COLUMN IF NOT EXISTS "subscription_starts_on" DATE;
ALTER TABLE "platform_clinic_files" DROP CONSTRAINT IF EXISTS "platform_clinic_files_range_ordered";
ALTER TABLE "platform_clinic_files" ADD CONSTRAINT "platform_clinic_files_range_ordered"
  CHECK ("subscription_starts_on" IS NULL OR "renewal_on" IS NULL OR "subscription_starts_on" <= "renewal_on");
