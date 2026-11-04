-- Reverses 20261103053100_doctor_on_admin_membership.
DROP TRIGGER memberships_doctor_role ON memberships;
DROP TRIGGER doctors_membership_role ON doctors;
DROP FUNCTION enforce_doctor_membership_role();
DROP FUNCTION membership_practising_doctor(uuid, uuid);

DELETE FROM _prisma_migrations WHERE migration_name = '20261103053100_doctor_on_admin_membership';
