-- CHARTS-DESIGN §12 (R2): the eye record as one append-only table, one row per visit with per-eye acuity, IOP and spectacle prescription, a
-- reason on re-save; the prescription's rules hold in the database too. OPHTHALMOLOGY v2 drops the fields the record now holds (Q4).
CREATE TABLE "eye_exam_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "right_va_unaided" TEXT, "left_va_unaided" TEXT,
    "right_va_corrected" TEXT, "left_va_corrected" TEXT,
    "right_va_pinhole" TEXT, "left_va_pinhole" TEXT,
    "right_iop" DECIMAL(4,1), "left_iop" DECIMAL(4,1),
    "right_sphere" DECIMAL(5,2), "left_sphere" DECIMAL(5,2),
    "right_cylinder" DECIMAL(5,2), "left_cylinder" DECIMAL(5,2),
    "right_axis" INTEGER, "left_axis" INTEGER,
    "right_add" DECIMAL(4,2), "left_add" DECIMAL(4,2),
    "pd_mm" DECIMAL(3,1), "near_pd_mm" DECIMAL(3,1),
    "reason" TEXT,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eye_exam_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "eye_exam_entries_acuity" CHECK (
        array_remove(ARRAY["right_va_unaided", "left_va_unaided", "right_va_corrected", "left_va_corrected", "right_va_pinhole", "left_va_pinhole"], NULL)
        <@ ARRAY['6/4','6/5','6/6','6/7.5','6/9','6/12','6/18','6/24','6/36','6/60','5/60','4/60','3/60','2/60','1/60','CF','HM','PL','NPL']),
    CONSTRAINT "eye_exam_entries_iop" CHECK (("right_iop" IS NULL OR "right_iop" BETWEEN 0 AND 80) AND ("left_iop" IS NULL OR "left_iop" BETWEEN 0 AND 80)),
    CONSTRAINT "eye_exam_entries_quarters" CHECK (
        ("right_sphere" IS NULL OR ("right_sphere" * 4 = round("right_sphere" * 4) AND "right_sphere" BETWEEN -30 AND 30))
        AND ("left_sphere" IS NULL OR ("left_sphere" * 4 = round("left_sphere" * 4) AND "left_sphere" BETWEEN -30 AND 30))
        AND ("right_cylinder" IS NULL OR ("right_cylinder" * 4 = round("right_cylinder" * 4) AND "right_cylinder" BETWEEN -10 AND 10))
        AND ("left_cylinder" IS NULL OR ("left_cylinder" * 4 = round("left_cylinder" * 4) AND "left_cylinder" BETWEEN -10 AND 10))
        AND ("right_add" IS NULL OR ("right_add" * 4 = round("right_add" * 4) AND "right_add" BETWEEN 0.25 AND 4))
        AND ("left_add" IS NULL OR ("left_add" * 4 = round("left_add" * 4) AND "left_add" BETWEEN 0.25 AND 4))),
    CONSTRAINT "eye_exam_entries_axis_with_cylinder" CHECK (
        ((coalesce("right_cylinder", 0) <> 0) = ("right_axis" IS NOT NULL)) AND ((coalesce("left_cylinder", 0) <> 0) = ("left_axis" IS NOT NULL))
        AND ("right_axis" IS NULL OR "right_axis" BETWEEN 1 AND 180) AND ("left_axis" IS NULL OR "left_axis" BETWEEN 1 AND 180)),
    -- The binocular distance PD and the optional near PD, 40-80 mm in half millimetres (corrected 2026-11-18, §12.1).
    CONSTRAINT "eye_exam_entries_pd" CHECK (
        ("pd_mm" IS NULL OR ("pd_mm" BETWEEN 40 AND 80 AND "pd_mm" * 2 = round("pd_mm" * 2)))
        AND ("near_pd_mm" IS NULL OR ("near_pd_mm" BETWEEN 40 AND 80 AND "near_pd_mm" * 2 = round("near_pd_mm" * 2)))),
    CONSTRAINT "eye_exam_entries_reason_given" CHECK ("reason" IS NULL OR btrim("reason") <> '')
);
CREATE INDEX "eye_exam_entries_tenant_id_patient_id_idx" ON "eye_exam_entries"("tenant_id", "patient_id");
ALTER TABLE "eye_exam_entries" ADD CONSTRAINT "eye_exam_entries_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "eye_exam_entries" ADD CONSTRAINT "eye_exam_entries_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "eye_exam_entries" ADD CONSTRAINT "eye_exam_entries_visit_id_fkey"
    FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "eye_exam_entries" ADD CONSTRAINT "eye_exam_entries_recorded_by_user_id_fkey"
    FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE eye_exam_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE eye_exam_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON eye_exam_entries
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON eye_exam_entries FROM clinic_os_app;
GRANT SELECT, INSERT ON eye_exam_entries TO clinic_os_app;
CREATE TRIGGER eye_exam_entries_append_only
  BEFORE UPDATE OR DELETE ON eye_exam_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER eye_exam_entries_audit AFTER INSERT OR UPDATE OR DELETE ON eye_exam_entries
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

INSERT INTO specialty_templates (code, version, fields, removal_notes) VALUES
('OPHTHALMOLOGY', 2, '[
  {"key": "anterior_segment", "label": "Anterior segment", "type": "long"},
  {"key": "fundus", "label": "Fundus", "type": "long"},
  {"key": "glasses_worn", "label": "Glasses worn", "type": "yesno"}]', '{
  "visual_acuity_right": {"en": "now recorded in the eye record", "ar": "تُسجَّل الآن في سجل العين"},
  "visual_acuity_left": {"en": "now recorded in the eye record", "ar": "تُسجَّل الآن في سجل العين"},
  "iop_right": {"en": "now recorded in the eye record", "ar": "يُسجَّل الآن في سجل العين"},
  "iop_left": {"en": "now recorded in the eye record", "ar": "يُسجَّل الآن في سجل العين"},
  "refraction_right": {"en": "now recorded as the spectacle prescription in the eye record", "ar": "تُسجَّل الآن كوصفة النظارة في سجل العين"},
  "refraction_left": {"en": "now recorded as the spectacle prescription in the eye record", "ar": "تُسجَّل الآن كوصفة النظارة في سجل العين"}}');
