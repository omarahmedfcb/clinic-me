-- Ruled 2026-11-21: a drug the database lacks is added by the doctor inline, a name and a strength, to the clinic's own list for reuse,
-- searched beside the public list and marked clinic-added. Append-only: a wrong entry is left alone, never edited away from a printed one.
CREATE TABLE "clinic_drugs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "strength" TEXT,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "clinic_drugs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "clinic_drugs_named" CHECK (btrim("name") <> '' AND char_length("name") <= 120 AND ("strength" IS NULL OR (btrim("strength") <> '' AND char_length("strength") <= 60)))
);
CREATE UNIQUE INDEX "clinic_drugs_once_per_clinic" ON "clinic_drugs"("tenant_id", lower(btrim("name")), lower(btrim(coalesce("strength", ''))));
CREATE INDEX "clinic_drugs_tenant_id_idx" ON "clinic_drugs"("tenant_id");
ALTER TABLE "clinic_drugs" ADD CONSTRAINT "clinic_drugs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "clinic_drugs" ADD CONSTRAINT "clinic_drugs_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE clinic_drugs ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_drugs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON clinic_drugs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON clinic_drugs FROM clinic_os_app;
GRANT SELECT, INSERT ON clinic_drugs TO clinic_os_app;
CREATE TRIGGER clinic_drugs_audit AFTER INSERT OR UPDATE OR DELETE ON clinic_drugs FOR EACH ROW EXECUTE FUNCTION audit_row_change();
