-- QA 2026-11-28 B4: a prescription line names the unit of its dose, frequency and duration, so it prints in words. A line written
-- before this has no units and prints as it was; a line with units carries all three, each with the number it needs. No row is rewritten.
ALTER TABLE "prescription_items" ADD COLUMN "dose_unit" TEXT;
ALTER TABLE "prescription_items" ADD COLUMN "frequency_unit" TEXT;
ALTER TABLE "prescription_items" ADD COLUMN "duration_unit" TEXT;

ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_units_together" CHECK (
  ("dose_unit" IS NULL) = ("frequency_unit" IS NULL) AND ("dose_unit" IS NULL) = ("duration_unit" IS NULL)
);
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_dose_unit" CHECK (
  "dose_unit" IS NULL OR (
    "dose_unit" IN ('TABLET', 'CAPSULE', 'ML', 'DROP', 'SACHET', 'SPOON', 'PUFF', 'AMPOULE', 'SUPPOSITORY', 'APPLICATION')
    AND "dose" ~ '^[0-9]+([.][0-9]+)?$' AND "dose" !~ '^0+([.]0+)?$'
  )
);
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_frequency_unit" CHECK (
  "frequency_unit" IS NULL
  OR ("frequency_unit" = 'AS_NEEDED' AND "frequency" = '')
  OR ("frequency_unit" IN ('PER_DAY', 'EVERY_HOURS') AND "frequency" ~ '^[1-9][0-9]{0,2}$')
);
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_duration_unit" CHECK (
  "duration_unit" IS NULL
  OR ("duration_unit" = 'ONGOING' AND "duration" = '')
  OR ("duration_unit" IN ('DAYS', 'WEEKS', 'MONTHS') AND "duration" ~ '^[1-9][0-9]{0,2}$')
);
