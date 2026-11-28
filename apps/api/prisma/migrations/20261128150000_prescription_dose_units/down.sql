ALTER TABLE "prescription_items" DROP CONSTRAINT IF EXISTS "prescription_items_duration_unit";
ALTER TABLE "prescription_items" DROP CONSTRAINT IF EXISTS "prescription_items_frequency_unit";
ALTER TABLE "prescription_items" DROP CONSTRAINT IF EXISTS "prescription_items_dose_unit";
ALTER TABLE "prescription_items" DROP CONSTRAINT IF EXISTS "prescription_items_units_together";
ALTER TABLE "prescription_items" DROP COLUMN IF EXISTS "duration_unit";
ALTER TABLE "prescription_items" DROP COLUMN IF EXISTS "frequency_unit";
ALTER TABLE "prescription_items" DROP COLUMN IF EXISTS "dose_unit";
