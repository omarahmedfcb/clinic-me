-- Reverses 20261104130000_platform_clinic_list.
DROP FUNCTION platform_clinic_list_facts();
DROP POLICY definer_reads ON doctor_specialties;
REVOKE SELECT ON doctor_specialties FROM clinic_os_definer;

DELETE FROM _prisma_migrations WHERE migration_name = '20261104130000_platform_clinic_list';
