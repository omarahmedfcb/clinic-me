-- Ruled 2026-11-26: a doctor adds an addendum to a completed visit, append-only with its author and time, shown under the visit; the
-- visit's own text is never edited. The app may only insert and read; the branch is the visit's, set here, so the audit row is scoped.
CREATE TABLE "visit_addenda" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "visit_addenda_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visit_addenda_body" CHECK (btrim("body") <> '' AND char_length("body") <= 5000)
);
CREATE INDEX "visit_addenda_tenant_id_visit_id_idx" ON "visit_addenda"("tenant_id", "visit_id");
ALTER TABLE "visit_addenda" ADD CONSTRAINT "visit_addenda_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_addenda" ADD CONSTRAINT "visit_addenda_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_addenda" ADD CONSTRAINT "visit_addenda_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_addenda" ADD CONSTRAINT "visit_addenda_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION guard_visit_addendum() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_status "VisitStatus";
  v_branch uuid;
  v_tenant uuid;
BEGIN
  SELECT status, branch_id, tenant_id INTO v_status, v_branch, v_tenant FROM visits WHERE id = NEW.visit_id;
  IF v_tenant IS DISTINCT FROM NEW.tenant_id OR v_status IS DISTINCT FROM 'COMPLETED' THEN
    RAISE EXCEPTION 'visit_addenda: an addendum is added only to a completed visit of the same clinic'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'visit_addendum_on_completed_visit';
  END IF;
  NEW.branch_id := v_branch;
  RETURN NEW;
END;
$$;
CREATE TRIGGER visit_addenda_guard BEFORE INSERT ON visit_addenda FOR EACH ROW EXECUTE FUNCTION guard_visit_addendum();

ALTER TABLE visit_addenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit_addenda FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON visit_addenda USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

GRANT SELECT, INSERT ON visit_addenda TO clinic_os_app;
REVOKE UPDATE, DELETE, TRUNCATE ON visit_addenda FROM clinic_os_app;

CREATE TRIGGER visit_addenda_audit AFTER INSERT OR UPDATE OR DELETE ON visit_addenda FOR EACH ROW EXECUTE FUNCTION audit_row_change();
