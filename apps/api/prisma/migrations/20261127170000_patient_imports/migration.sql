-- PATIENT-IMPORT-DESIGN §6: one row per imported file, sha256 unique per clinic; each imported patient points at it, and a birth date
-- from an age is marked estimated (ruled 2026-11-28). The app inserts and reads imports only; constant defaults rewrite no existing row.
CREATE TABLE "patient_imports" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "created_count" INTEGER NOT NULL,
    "skipped_count" INTEGER NOT NULL,
    "error_count" INTEGER NOT NULL,
    "imported_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "patient_imports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "patient_imports_sha256_shape" CHECK ("file_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "patient_imports_counts" CHECK ("created_count" >= 0 AND "skipped_count" >= 0 AND "error_count" >= 0
      AND "created_count" + "skipped_count" + "error_count" <= 5000),
    CONSTRAINT "patient_imports_file_name" CHECK (char_length("file_name") BETWEEN 1 AND 255)
);
CREATE UNIQUE INDEX "patient_imports_tenant_id_file_sha256_key" ON "patient_imports"("tenant_id", "file_sha256");
ALTER TABLE "patient_imports" ADD CONSTRAINT "patient_imports_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_imports" ADD CONSTRAINT "patient_imports_imported_by_user_id_fkey" FOREIGN KEY ("imported_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE patient_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON patient_imports USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

GRANT SELECT, INSERT ON patient_imports TO clinic_os_app;
REVOKE UPDATE, DELETE, TRUNCATE ON patient_imports FROM clinic_os_app;

CREATE TRIGGER patient_imports_audit AFTER INSERT OR UPDATE OR DELETE ON patient_imports FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE "patients" ADD COLUMN "date_of_birth_estimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "patients" ADD CONSTRAINT "patients_estimated_birth_has_date" CHECK (NOT "date_of_birth_estimated" OR "date_of_birth" IS NOT NULL);

ALTER TABLE "patients" ADD COLUMN "import_id" UUID;
ALTER TABLE "patients" ADD CONSTRAINT "patients_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "patient_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "patients_import_id_idx" ON "patients"("import_id");
