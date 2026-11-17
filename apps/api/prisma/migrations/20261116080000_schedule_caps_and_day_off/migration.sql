-- SCHEDULE-DESIGN (ruled 2026-11-16): per-service daily caps per doctor, branch and weekday; the approval marker a booking past a cap
-- carries beside its status; the notices to the doctor and the desk; and the two new outbound messages (a booking confirmed, a day off).
CREATE TABLE "doctor_service_caps" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "service_id" UUID NOT NULL,
    "cap" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "doctor_service_caps_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doctor_service_caps_weekday_range" CHECK ("weekday" BETWEEN 0 AND 6),
    CONSTRAINT "doctor_service_caps_cap_positive" CHECK ("cap" > 0)
);
CREATE UNIQUE INDEX "doctor_service_caps_doctor_branch_weekday_service_key"
    ON "doctor_service_caps"("doctor_id", "branch_id", "weekday", "service_id");
CREATE INDEX "doctor_service_caps_tenant_id_idx" ON "doctor_service_caps"("tenant_id");
ALTER TABLE "doctor_service_caps" ADD CONSTRAINT "doctor_service_caps_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_service_caps" ADD CONSTRAINT "doctor_service_caps_doctor_id_fkey"
    FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_service_caps" ADD CONSTRAINT "doctor_service_caps_service_id_fkey"
    FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "doctor_service_caps" ADD CONSTRAINT "doctor_service_caps_tenant_id_branch_id_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE doctor_service_caps ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_service_caps FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doctor_service_caps
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON doctor_service_caps TO clinic_os_app;
CREATE TRIGGER doctor_service_caps_audit AFTER INSERT OR UPDATE OR DELETE ON doctor_service_caps
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE "appointments" ADD COLUMN "pending_approval_since" TIMESTAMPTZ(6);
CREATE INDEX "appointments_pending_approval_idx" ON "appointments"("tenant_id", "doctor_id", "scheduled_start")
    WHERE "pending_approval_since" IS NOT NULL;

ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'BOOKING_PENDING_APPROVAL';
ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'BOOKING_DECLINED';

ALTER TABLE outbound_message_intents DROP CONSTRAINT outbound_message_intents_kind_known;
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_kind_known
    CHECK (kind IN ('APPOINTMENT_REMINDER', 'REMINDER_AUTO_CANCELLED', 'CALL_IN', 'VISIT_DOCUMENTS', 'VACCINE_DUE', 'BOOKING_CONFIRMED', 'DOCTOR_DAY_OFF'));
