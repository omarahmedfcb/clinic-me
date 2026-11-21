-- CHARTS-DESIGN §14 (R4): the hearing record, one append-only audiogram per visit with a reason on re-save. The cells (per ear, air and
-- bone, six frequencies, masked and no-response marks) are one JSON object checked by ent/hearing.ts; their steps are checked again below.
CREATE TABLE "hearing_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "audiogram" JSONB NOT NULL,
    "reason" TEXT,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hearing_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hearing_entries_audiogram_object" CHECK (jsonb_typeof("audiogram") = 'object'),
    CONSTRAINT "hearing_entries_reason_given" CHECK ("reason" IS NULL OR btrim("reason") <> '')
);
CREATE INDEX "hearing_entries_tenant_id_patient_id_idx" ON "hearing_entries"("tenant_id", "patient_id");
ALTER TABLE "hearing_entries" ADD CONSTRAINT "hearing_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hearing_entries" ADD CONSTRAINT "hearing_entries_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hearing_entries" ADD CONSTRAINT "hearing_entries_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hearing_entries" ADD CONSTRAINT "hearing_entries_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every threshold in the object, wherever it sits, is −10 to 120 dB HL in 5 dB steps.
CREATE FUNCTION hearing_thresholds_valid(audiogram jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(bool_and((cell->>'db') ~ '^-?\d+$' AND (cell->>'db')::int BETWEEN -10 AND 120 AND (cell->>'db')::int % 5 = 0), true)
  FROM jsonb_each(audiogram) AS ears(ear, sides), jsonb_each(sides) AS kinds(kind, cells), jsonb_each(cells) AS points(freq, cell)
  WHERE jsonb_typeof(cell) = 'object';
$$;
ALTER TABLE hearing_entries ADD CONSTRAINT hearing_entries_thresholds CHECK (hearing_thresholds_valid(audiogram));

ALTER TABLE hearing_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE hearing_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON hearing_entries
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON hearing_entries FROM clinic_os_app;
GRANT SELECT, INSERT ON hearing_entries TO clinic_os_app;
CREATE TRIGGER hearing_entries_append_only BEFORE UPDATE OR DELETE ON hearing_entries FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER hearing_entries_audit AFTER INSERT OR UPDATE OR DELETE ON hearing_entries FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE patient_sheet_sends DROP CONSTRAINT patient_sheet_sends_kind_known;
ALTER TABLE patient_sheet_sends ADD CONSTRAINT patient_sheet_sends_kind_known CHECK ("kind" IN ('VACCINATIONS', 'TREATMENT_PLAN', 'ANTENATAL', 'SPECTACLES', 'DIET_PLAN', 'HEARING'));
