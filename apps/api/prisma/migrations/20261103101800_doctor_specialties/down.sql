-- Reverses 20261103101800_doctor_specialties. The specialties are a setting an admin can choose again, not a record.
DROP TABLE "doctor_specialties";

DELETE FROM _prisma_migrations WHERE migration_name = '20261103101800_doctor_specialties';
