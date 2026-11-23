-- EXPENSES-DESIGN (approved on #309, 2026-11-21): the clinic's expense ledger, insert-only, a wrong row voided with a reason, and the
-- bills behind it in office_files on the attachments' storage. Salary and purchase rows arrive with attendance and inventory.
CREATE TYPE "ExpenseCategoryKey" AS ENUM ('SALARIES', 'RENT', 'MAINTENANCE', 'CONSUMABLES', 'CLINIC_ASSETS', 'OTHER');
CREATE TYPE "ExpenseSource" AS ENUM ('MANUAL', 'SALARY', 'PURCHASE');

CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "builtin_key" "ExpenseCategoryKey",
    "name_ar" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expense_categories_name_given" CHECK (btrim("name_ar") = "name_ar" AND "name_ar" <> '' AND char_length("name_ar") <= 60),
    CONSTRAINT "expense_categories_builtin_stays_active" CHECK ("builtin_key" IS NULL OR "is_active")
);
CREATE UNIQUE INDEX "expense_categories_tenant_id_id_key" ON "expense_categories"("tenant_id", "id");
CREATE UNIQUE INDEX "expense_categories_tenant_id_builtin_key_key" ON "expense_categories"("tenant_id", "builtin_key");
CREATE UNIQUE INDEX "expense_categories_tenant_id_name_ar_key" ON "expense_categories"("tenant_id", "name_ar");
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION seed_expense_categories(p_tenant uuid) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO expense_categories (id, tenant_id, builtin_key, name_ar)
  SELECT uuid_generate_v7(), p_tenant, k.key::"ExpenseCategoryKey", k.name
  FROM (VALUES ('SALARIES', 'رواتب'), ('RENT', 'إيجار'), ('MAINTENANCE', 'صيانة'), ('CONSUMABLES', 'مستلزمات'),
               ('CLINIC_ASSETS', 'أصول العيادة'), ('OTHER', 'أخرى')) AS k(key, name)
  ON CONFLICT DO NOTHING;
$$;
CREATE FUNCTION seed_expense_categories_for_branch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM seed_expense_categories(NEW.tenant_id);
  RETURN NULL;
END;
$$;
CREATE TRIGGER branches_seed_expense_categories AFTER INSERT ON branches
  FOR EACH ROW WHEN (NEW.is_default) EXECUTE FUNCTION seed_expense_categories_for_branch();

CREATE TABLE "office_files" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "uploaded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "office_files_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "office_files_size_positive" CHECK ("size_bytes" > 0)
);
CREATE UNIQUE INDEX "office_files_storage_key_key" ON "office_files"("storage_key");
CREATE UNIQUE INDEX "office_files_tenant_id_id_key" ON "office_files"("tenant_id", "id");
ALTER TABLE "office_files" ADD CONSTRAINT "office_files_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "office_files" ADD CONSTRAINT "office_files_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "expense_date" DATE NOT NULL,
    "note" TEXT,
    "office_file_id" UUID,
    "source" "ExpenseSource" NOT NULL DEFAULT 'MANUAL',
    "salary_payment_id" UUID,
    "purchase_invoice_id" UUID,
    "entered_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expenses_amount_positive" CHECK ("amount_minor" > 0),
    CONSTRAINT "expenses_note_bounded" CHECK ("note" IS NULL OR (btrim("note") <> '' AND char_length("note") <= 500)),
    CONSTRAINT "expenses_source_has_its_reference" CHECK (
      ("source" = 'MANUAL' AND "salary_payment_id" IS NULL AND "purchase_invoice_id" IS NULL)
      OR ("source" = 'SALARY' AND "salary_payment_id" IS NOT NULL AND "purchase_invoice_id" IS NULL)
      OR ("source" = 'PURCHASE' AND "purchase_invoice_id" IS NOT NULL AND "salary_payment_id" IS NULL)
    )
);
CREATE INDEX "expenses_tenant_id_branch_id_expense_date_idx" ON "expenses"("tenant_id", "branch_id", "expense_date");
CREATE UNIQUE INDEX "expenses_salary_payment_id_key" ON "expenses"("salary_payment_id");
CREATE UNIQUE INDEX "expenses_purchase_invoice_id_key" ON "expenses"("purchase_invoice_id");
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "expense_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_office_file_fkey" FOREIGN KEY ("tenant_id", "office_file_id") REFERENCES "office_files"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_entered_by_user_id_fkey" FOREIGN KEY ("entered_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER expenses_stamp_currency BEFORE INSERT ON expenses FOR EACH ROW EXECUTE FUNCTION stamp_currency();

CREATE TABLE "expense_voids" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "voided_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expense_voids_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expense_voids_reason_given" CHECK (btrim("reason") <> '' AND char_length("reason") <= 300)
);
CREATE UNIQUE INDEX "expense_voids_expense_id_key" ON "expense_voids"("expense_id");
ALTER TABLE "expense_voids" ADD CONSTRAINT "expense_voids_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_voids" ADD CONSTRAINT "expense_voids_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_voids" ADD CONSTRAINT "expense_voids_voided_by_user_id_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION refuse_voiding_a_module_expense() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT source FROM expenses WHERE id = NEW.expense_id) <> 'MANUAL' THEN
    RAISE EXCEPTION 'expense_voids: a salary or purchase expense is voided only through its own module';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER expense_voids_manual_only BEFORE INSERT ON expense_voids FOR EACH ROW EXECUTE FUNCTION refuse_voiding_a_module_expense();

ALTER TABLE office_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE office_files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON office_files
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON expenses
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE expense_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_voids FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON expense_voids
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON expense_categories
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

REVOKE UPDATE, DELETE, TRUNCATE ON office_files, expenses, expense_voids, expense_categories FROM clinic_os_app;
GRANT SELECT, INSERT ON office_files, expenses, expense_voids, expense_categories TO clinic_os_app;
GRANT UPDATE ("is_active") ON expense_categories TO clinic_os_app;
-- A void's audit row takes its expense's branch, as every derived child does (audit scope, D14).
CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_actor_id   uuid;
  v_actor_role text;
  v_tenant_id  uuid;
  v_entity_id  uuid;
  v_action     "AuditAction";
  v_previous   jsonb;
  v_new        jsonb;
  v_row        jsonb;
  v_branch_id  uuid;
  v_support    uuid;
BEGIN
  v_actor_id := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;

  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION
      'Audit: refusing to write % on %.% with no actor bound', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING HINT = 'Bind app.current_actor_id first. Application code does this via withTenant(); '
                   'an unattended process should bind system_actor_id(). See SCHEMA-DECISIONS.md D16.',
            ERRCODE = 'raise_exception';
  END IF;

  v_support := NULLIF(current_setting('app.current_support_session_id', true), '')::uuid;
  IF v_support IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM support_sessions s WHERE s.id = v_support AND s.status = 'ACTIVE' AND s.expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'support session % is not live: no write is allowed under it', v_support
      USING ERRCODE = 'check_violation', CONSTRAINT = 'support_session_live';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action    := 'CREATE';
    v_tenant_id := NEW.tenant_id;
    v_entity_id := NEW.id;
    v_previous  := NULL;
    v_new       := to_jsonb(NEW);
  ELSIF TG_OP = 'UPDATE' THEN
    v_action    := 'UPDATE';
    v_tenant_id := NEW.tenant_id;
    v_entity_id := NEW.id;
    v_previous  := to_jsonb(OLD);
    v_new       := to_jsonb(NEW);
  ELSE
    v_action    := 'DELETE';
    v_tenant_id := OLD.tenant_id;
    v_entity_id := OLD.id;
    v_previous  := to_jsonb(OLD);
    v_new       := NULL;
  END IF;

  v_row := COALESCE(v_new, v_previous);
  IF v_row ? 'branch_id' THEN
    v_branch_id := NULLIF(v_row->>'branch_id', '')::uuid;
  ELSE
    v_branch_id := CASE TG_TABLE_NAME
      WHEN 'appointment_events'  THEN (SELECT branch_id FROM appointments       WHERE id = (v_row->>'appointment_id')::uuid)
      WHEN 'visit_revisions'     THEN (SELECT branch_id FROM visits             WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_procedures'    THEN (SELECT branch_id FROM visits             WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_investigations' THEN (SELECT branch_id FROM visits            WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'dental_plan_items'   THEN (SELECT branch_id FROM visits             WHERE id = (v_row->>'planned_visit_id')::uuid)
      WHEN 'dental_plan_item_events' THEN (SELECT v.branch_id FROM dental_plan_items i JOIN visits v ON v.id = i.planned_visit_id WHERE i.id = (v_row->>'item_id')::uuid)
      WHEN 'expense_voids' THEN (SELECT e.branch_id FROM expenses e WHERE e.id = (v_row->>'expense_id')::uuid)
      WHEN 'visit_specialty_sections'          THEN (SELECT branch_id FROM visits WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_specialty_section_revisions' THEN (SELECT branch_id FROM visits WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'visit_charge_lines'  THEN (SELECT branch_id FROM visit_charges      WHERE id = (v_row->>'charge_id')::uuid)
      WHEN 'payment_adjustments' THEN (SELECT branch_id FROM payments           WHERE id = (v_row->>'payment_id')::uuid)
      WHEN 'schedule_breaks'     THEN (SELECT branch_id FROM schedule_templates WHERE id = (v_row->>'schedule_template_id')::uuid)
      WHEN 'branches'            THEN (v_row->>'id')::uuid
    END;
    v_branch_id := COALESCE(v_branch_id, NULLIF(current_setting('app.current_branch_id', true), '')::uuid);
  END IF;

  SELECT m.role::text INTO v_actor_role
  FROM memberships m
  WHERE m.tenant_id = v_tenant_id
    AND m.user_id = v_actor_id
    AND m.status = 'ACTIVE'
  LIMIT 1;

  IF v_actor_role IS NULL THEN
    v_actor_role := CASE WHEN v_actor_id = system_actor_id() THEN 'SYSTEM' ELSE 'UNKNOWN' END;
  END IF;

  INSERT INTO audit_logs (
    id, tenant_id, actor_user_id, actor_role, action,
    entity_type, entity_id, previous_state, new_state, ip_address, user_agent, created_at, branch_id, scope
  )
  VALUES (
    uuid_generate_v7(),
    v_tenant_id,
    v_actor_id,
    v_actor_role,
    v_action,
    TG_TABLE_NAME,
    v_entity_id,
    v_previous,
    v_new,
    COALESCE(NULLIF(current_setting('app.current_ip', true), ''), 'unknown'),
    COALESCE(NULLIF(current_setting('app.current_user_agent', true), ''), 'unknown'),
    now(),
    v_branch_id,
    CASE WHEN v_branch_id IS NULL THEN 'UNSCOPED' ELSE 'ONE_BRANCH' END::"AuditScope"
  );

  RETURN NULL;
END;
$$;

CREATE TRIGGER office_files_audit AFTER INSERT OR UPDATE OR DELETE ON office_files FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER expenses_audit AFTER INSERT OR UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER expense_voids_audit AFTER INSERT OR UPDATE OR DELETE ON expense_voids FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER expense_categories_audit AFTER INSERT OR UPDATE OR DELETE ON expense_categories FOR EACH ROW EXECUTE FUNCTION audit_row_change();

SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
SELECT seed_expense_categories(id) FROM tenants;
SELECT set_config('app.current_actor_id', '', false);
