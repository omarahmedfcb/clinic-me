-- Release F4 (docs/TEMPLATES-DESIGN.md §6): a completed visit's specialty section corrected within the amendment window, each
-- correction kept with the values it replaced, its reason and its actor. Append-only under the D5 trigger, like visit_revisions.
CREATE TABLE "visit_specialty_section_revisions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "previous_values" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_specialty_section_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visit_specialty_section_revisions_values_object" CHECK (jsonb_typeof("previous_values") = 'object'),
    CONSTRAINT "visit_specialty_section_revisions_reason_given" CHECK (btrim("reason") <> '')
);
CREATE INDEX "visit_specialty_section_revisions_tenant_id_section_id_idx" ON "visit_specialty_section_revisions"("tenant_id", "section_id");
ALTER TABLE "visit_specialty_section_revisions" ADD CONSTRAINT "visit_specialty_section_revisions_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_specialty_section_revisions" ADD CONSTRAINT "visit_specialty_section_revisions_section_id_fkey"
    FOREIGN KEY ("section_id") REFERENCES "visit_specialty_sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_specialty_section_revisions" ADD CONSTRAINT "visit_specialty_section_revisions_visit_id_fkey"
    FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_specialty_section_revisions" ADD CONSTRAINT "visit_specialty_section_revisions_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE visit_specialty_section_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit_specialty_section_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON visit_specialty_section_revisions
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON visit_specialty_section_revisions FROM clinic_os_app;
GRANT SELECT, INSERT ON visit_specialty_section_revisions TO clinic_os_app;
CREATE TRIGGER visit_specialty_section_revisions_append_only
  BEFORE UPDATE OR DELETE ON visit_specialty_section_revisions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER visit_specialty_section_revisions_audit AFTER INSERT OR UPDATE OR DELETE ON visit_specialty_section_revisions
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
