-- Reverses 20261103071800_subscription_range. Refuses once a start day is recorded: that is the vendor's record of what was paid for.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM platform_clinic_files WHERE subscription_starts_on IS NOT NULL) THEN
    RAISE EXCEPTION 'subscription range down: start days are recorded, and they are what was paid for.';
  END IF;
END
$$;
ALTER TABLE "platform_clinic_files" DROP CONSTRAINT "platform_clinic_files_range_ordered";
ALTER TABLE "platform_clinic_files" DROP COLUMN "subscription_starts_on";

DELETE FROM _prisma_migrations WHERE migration_name = '20261103071800_subscription_range';
