-- Reverses 20261103073400_subscription_ranges_for_worker.
DROP FUNCTION subscription_ranges_for_worker();
DROP POLICY definer_reads ON platform_clinic_files;
REVOKE SELECT ON platform_clinic_files FROM clinic_os_definer;

DELETE FROM _prisma_migrations WHERE migration_name = '20261103073400_subscription_ranges_for_worker';
