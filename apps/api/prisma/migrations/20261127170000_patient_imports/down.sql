ALTER TABLE "patients" DROP COLUMN IF EXISTS "import_id";
ALTER TABLE "patients" DROP COLUMN IF EXISTS "date_of_birth_estimated";
DROP TABLE IF EXISTS "patient_imports";
