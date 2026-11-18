-- CHARTS-DESIGN §17: a patient sheet sent on WhatsApp is one append-only row holding the sheet as it stood when sent, its message
-- intent (PATIENT_SHEET), and a documents-link token that opens that row and nothing else of the visit.
ALTER TABLE outbound_message_intents DROP CONSTRAINT outbound_message_intents_kind_known;
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_kind_known
    CHECK (kind IN ('APPOINTMENT_REMINDER', 'REMINDER_AUTO_CANCELLED', 'CALL_IN', 'VISIT_DOCUMENTS', 'VACCINE_DUE', 'BOOKING_CONFIRMED', 'DOCTOR_DAY_OFF', 'PATIENT_SHEET'));

CREATE TABLE "patient_sheet_sends" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "intent_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "sent_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_sheet_sends_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "patient_sheet_sends_kind_known" CHECK ("kind" IN ('VACCINATIONS', 'TREATMENT_PLAN', 'ANTENATAL', 'SPECTACLES')),
    CONSTRAINT "patient_sheet_sends_content_object" CHECK (jsonb_typeof("content") = 'object')
);
CREATE UNIQUE INDEX "patient_sheet_sends_intent_id_key" ON "patient_sheet_sends"("intent_id");
CREATE INDEX "patient_sheet_sends_tenant_id_visit_id_idx" ON "patient_sheet_sends"("tenant_id", "visit_id");
ALTER TABLE "patient_sheet_sends" ADD CONSTRAINT "patient_sheet_sends_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_sheet_sends" ADD CONSTRAINT "patient_sheet_sends_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_sheet_sends" ADD CONSTRAINT "patient_sheet_sends_visit_id_fkey"
    FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_sheet_sends" ADD CONSTRAINT "patient_sheet_sends_doctor_id_fkey"
    FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_sheet_sends" ADD CONSTRAINT "patient_sheet_sends_intent_id_fkey"
    FOREIGN KEY ("intent_id") REFERENCES "outbound_message_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_sheet_sends" ADD CONSTRAINT "patient_sheet_sends_sent_by_user_id_fkey"
    FOREIGN KEY ("sent_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE patient_sheet_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_sheet_sends FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON patient_sheet_sends
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON patient_sheet_sends FROM clinic_os_app;
GRANT SELECT, INSERT ON patient_sheet_sends TO clinic_os_app;
CREATE TRIGGER patient_sheet_sends_append_only
  BEFORE UPDATE OR DELETE ON patient_sheet_sends
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER patient_sheet_sends_audit AFTER INSERT OR UPDATE OR DELETE ON patient_sheet_sends
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE visit_document_links ADD COLUMN sheet_send_id UUID REFERENCES patient_sheet_sends(id);

DROP FUNCTION resolve_visit_document_link(text);
CREATE FUNCTION resolve_visit_document_link(p_token_hash text)
RETURNS TABLE (link_id uuid, tenant_id uuid, visit_id uuid, sheet_send_id uuid, expires_at timestamptz, revoked_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT l.id, l.tenant_id, l.visit_id, l.sheet_send_id, l.expires_at, l.revoked_at
  FROM visit_document_links l
  WHERE l.token_hash = p_token_hash;
$$;
REVOKE ALL ON FUNCTION resolve_visit_document_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_visit_document_link(text) TO clinic_os_app;
ALTER FUNCTION resolve_visit_document_link(text) OWNER TO clinic_os_definer;
