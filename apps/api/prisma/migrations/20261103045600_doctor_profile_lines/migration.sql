-- Release item C: up to five free lines per language (specialty, fellowships, ...), printed under the doctor's name on the
-- sheets and the letterhead. The application bounds each line's length; the database bounds the count.
ALTER TABLE "doctors"
  ADD COLUMN "profile_lines_ar" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "profile_lines_en" TEXT[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "doctors_profile_lines_at_most_five" CHECK (cardinality("profile_lines_ar") <= 5 AND cardinality("profile_lines_en") <= 5);
