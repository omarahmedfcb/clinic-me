-- Reverses 20261103045600_doctor_profile_lines. The lines are print text the doctor can type again, not a record.
ALTER TABLE "doctors" DROP CONSTRAINT "doctors_profile_lines_at_most_five", DROP COLUMN "profile_lines_en", DROP COLUMN "profile_lines_ar";

DELETE FROM _prisma_migrations WHERE migration_name = '20261103045600_doctor_profile_lines';
