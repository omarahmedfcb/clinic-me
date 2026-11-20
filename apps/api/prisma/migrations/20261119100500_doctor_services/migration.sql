-- Ruled 2026-11-19 (the #303 preview): the services a doctor offers. No row for a doctor means every service of the clinic, so an
-- existing clinic changes nothing until its admin narrows a doctor; the set is replaced whole, so a link is inserted or deleted, never edited.
CREATE TABLE "doctor_services" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doctor_services_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "doctor_services_doctor_id_service_id_key" ON "doctor_services"("doctor_id", "service_id");
CREATE INDEX "doctor_services_tenant_id_idx" ON "doctor_services"("tenant_id");
ALTER TABLE "doctor_services" ADD CONSTRAINT "doctor_services_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_services" ADD CONSTRAINT "doctor_services_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_services" ADD CONSTRAINT "doctor_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE doctor_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_services FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doctor_services
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, TRUNCATE ON doctor_services FROM clinic_os_app;
GRANT SELECT, INSERT, DELETE ON doctor_services TO clinic_os_app;
CREATE TRIGGER doctor_services_audit AFTER INSERT OR UPDATE OR DELETE ON doctor_services FOR EACH ROW EXECUTE FUNCTION audit_row_change();
