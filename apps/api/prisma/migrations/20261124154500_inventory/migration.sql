-- INVENTORY-DESIGN §1-7 (approved on #309, rulings §9): items, purchase invoices with their batches, movements insert-only with a batch's
-- remaining quantity written only by their trigger, voids refused once a batch is used, and the visit's consumables frozen at completion.
CREATE TYPE "StockMovementKind" AS ENUM ('PURCHASE', 'CONSUMPTION', 'SHORTFALL', 'ADJUSTMENT', 'VOID');

CREATE TABLE "inventory_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "brand" TEXT,
    "barcode" TEXT,
    "reorder_level" INTEGER,
    "expiry_warning_days" INTEGER NOT NULL DEFAULT 60,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_items_text" CHECK (btrim("name") <> '' AND char_length("name") <= 120 AND btrim("unit") <> '' AND char_length("unit") <= 30
      AND ("brand" IS NULL OR char_length("brand") <= 80) AND ("barcode" IS NULL OR (btrim("barcode") <> '' AND char_length("barcode") <= 64))),
    CONSTRAINT "inventory_items_levels" CHECK (("reorder_level" IS NULL OR "reorder_level" >= 0) AND "expiry_warning_days" BETWEEN 0 AND 3650)
);
CREATE UNIQUE INDEX "inventory_items_tenant_id_barcode_key" ON "inventory_items"("tenant_id", "barcode");
CREATE UNIQUE INDEX "inventory_items_tenant_id_id_key" ON "inventory_items"("tenant_id", "id");
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "purchase_invoices" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "supplier_name" TEXT NOT NULL,
    "purchased_on" DATE NOT NULL,
    "office_file_id" UUID,
    "total_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "entered_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "purchase_invoices_supplier" CHECK (btrim("supplier_name") <> '' AND char_length("supplier_name") <= 120),
    CONSTRAINT "purchase_invoices_total" CHECK ("total_minor" >= 0)
);
CREATE UNIQUE INDEX "purchase_invoices_tenant_id_id_key" ON "purchase_invoices"("tenant_id", "id");
CREATE INDEX "purchase_invoices_tenant_id_branch_id_purchased_on_idx" ON "purchase_invoices"("tenant_id", "branch_id", "purchased_on");
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_office_file_fkey" FOREIGN KEY ("office_file_id") REFERENCES "office_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_entered_by_fkey" FOREIGN KEY ("entered_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER purchase_invoices_stamp_currency BEFORE INSERT ON purchase_invoices FOR EACH ROW EXECUTE FUNCTION stamp_currency();

CREATE TABLE "purchase_invoice_voids" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "voided_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_invoice_voids_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "purchase_invoice_voids_reason_given" CHECK (btrim("reason") <> '' AND char_length("reason") <= 300)
);
CREATE UNIQUE INDEX "purchase_invoice_voids_invoice_id_key" ON "purchase_invoice_voids"("invoice_id");
CREATE UNIQUE INDEX "purchase_invoice_voids_tenant_id_invoice_id_key" ON "purchase_invoice_voids"("tenant_id", "invoice_id");
ALTER TABLE "purchase_invoice_voids" ADD CONSTRAINT "purchase_invoice_voids_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_invoice_voids" ADD CONSTRAINT "purchase_invoice_voids_invoice_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "purchase_invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_invoice_voids" ADD CONSTRAINT "purchase_invoice_voids_voided_by_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "stock_batches" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID,
    "item_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "expiry_date" DATE,
    "remaining" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_batches_quantities" CHECK ("quantity" > 0 AND "unit_price_minor" >= 0),
    CONSTRAINT "stock_batches_remaining_never_negative" CHECK ("remaining" >= 0)
);
CREATE UNIQUE INDEX "stock_batches_tenant_id_id_key" ON "stock_batches"("tenant_id", "id");
CREATE INDEX "stock_batches_tenant_id_branch_id_item_id_idx" ON "stock_batches"("tenant_id", "branch_id", "item_id");
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_invoice_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "purchase_invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_item_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER stock_batches_stamp_currency BEFORE INSERT ON stock_batches FOR EACH ROW EXECUTE FUNCTION stamp_currency();

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID,
    "item_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" "StockMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT,
    "visit_id" UUID,
    "invoice_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_movements_shape" CHECK ("quantity" <> 0 AND (
      ("kind" = 'PURCHASE' AND "quantity" > 0 AND "batch_id" IS NOT NULL AND "invoice_id" IS NOT NULL AND "visit_id" IS NULL)
      OR ("kind" = 'CONSUMPTION' AND "quantity" < 0 AND "batch_id" IS NOT NULL AND "visit_id" IS NOT NULL)
      OR ("kind" = 'SHORTFALL' AND "quantity" < 0 AND "batch_id" IS NULL AND "visit_id" IS NOT NULL)
      OR ("kind" = 'ADJUSTMENT' AND "batch_id" IS NOT NULL AND "visit_id" IS NULL AND btrim(coalesce("reason", '')) <> '')
      OR ("kind" = 'VOID' AND "quantity" < 0 AND "batch_id" IS NOT NULL AND "invoice_id" IS NOT NULL AND btrim(coalesce("reason", '')) <> ''))),
    CONSTRAINT "stock_movements_reason" CHECK ("reason" IS NULL OR char_length("reason") <= 300)
);
CREATE UNIQUE INDEX "stock_movements_once_per_visit" ON "stock_movements"("visit_id", "item_id", "batch_id") NULLS NOT DISTINCT WHERE "kind" IN ('CONSUMPTION', 'SHORTFALL');
CREATE INDEX "stock_movements_tenant_id_branch_id_item_id_created_at_idx" ON "stock_movements"("tenant_id", "branch_id", "item_id", "created_at");
CREATE UNIQUE INDEX "stock_movements_tenant_id_id_key" ON "stock_movements"("tenant_id", "id");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batch_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_visit_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_invoice_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "purchase_invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "visit_consumables" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "visit_consumables_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visit_consumables_quantity" CHECK ("quantity" > 0 AND "quantity" <= 10000)
);
CREATE UNIQUE INDEX "visit_consumables_visit_id_item_id_key" ON "visit_consumables"("visit_id", "item_id");
ALTER TABLE "visit_consumables" ADD CONSTRAINT "visit_consumables_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_consumables" ADD CONSTRAINT "visit_consumables_visit_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_consumables" ADD CONSTRAINT "visit_consumables_item_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_purchase_invoice_fkey" FOREIGN KEY ("tenant_id", "purchase_invoice_id") REFERENCES "purchase_invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION start_batch_empty() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.remaining := 0;
  RETURN NEW;
END;
$$;
CREATE TRIGGER stock_batches_start_empty BEFORE INSERT ON stock_batches FOR EACH ROW EXECUTE FUNCTION start_batch_empty();

CREATE FUNCTION apply_stock_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.batch_id IS NOT NULL THEN
    UPDATE stock_batches SET remaining = remaining + NEW.quantity WHERE id = NEW.batch_id AND tenant_id = NEW.tenant_id;
  END IF;
  RETURN NULL;
END;
$$;
ALTER FUNCTION apply_stock_movement() OWNER TO clinic_os_definer;
CREATE TRIGGER stock_movements_apply AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();
GRANT SELECT, UPDATE ON stock_batches TO clinic_os_definer;
CREATE POLICY definer_applies ON stock_batches FOR ALL TO clinic_os_definer USING (true) WITH CHECK (true);

CREATE FUNCTION guard_stock_batch_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.tenant_id, NEW.invoice_id, NEW.item_id, NEW.branch_id, NEW.quantity, NEW.unit_price_minor, NEW.currency, NEW.expiry_date, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.invoice_id, OLD.item_id, OLD.branch_id, OLD.quantity, OLD.unit_price_minor, OLD.currency, OLD.expiry_date, OLD.created_at) THEN
    RAISE EXCEPTION 'stock_batches_fixed: a batch changes only by its movements' USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_batches_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER stock_batches_update BEFORE UPDATE ON stock_batches FOR EACH ROW EXECUTE FUNCTION guard_stock_batch_update();

CREATE FUNCTION refuse_void_of_a_used_invoice() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM stock_movements m JOIN stock_batches b ON b.id = m.batch_id
              WHERE b.invoice_id = NEW.invoice_id AND m.kind NOT IN ('PURCHASE', 'VOID')) THEN
    RAISE EXCEPTION 'purchase_invoice_voids_unused: an invoice whose batches have been used is corrected by adjustments'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_invoice_voids_unused';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER purchase_invoice_voids_unused BEFORE INSERT ON purchase_invoice_voids FOR EACH ROW EXECUTE FUNCTION refuse_void_of_a_used_invoice();

CREATE FUNCTION freeze_completed_visit_consumables() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_visit uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.visit_id ELSE NEW.visit_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM visits v WHERE v.id = v_visit AND v.status <> 'DRAFT') THEN
    RAISE EXCEPTION 'visit_consumables_frozen: a completed visit''s consumables are frozen' USING ERRCODE = 'check_violation', CONSTRAINT = 'visit_consumables_frozen';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER visit_consumables_frozen BEFORE INSERT OR UPDATE OR DELETE ON visit_consumables FOR EACH ROW EXECUTE FUNCTION freeze_completed_visit_consumables();

CREATE OR REPLACE FUNCTION refuse_voiding_a_module_expense() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_source "ExpenseSource";
  v_payment uuid;
  v_invoice uuid;
BEGIN
  SELECT source, salary_payment_id, purchase_invoice_id INTO v_source, v_payment, v_invoice FROM expenses WHERE id = NEW.expense_id;
  IF v_source = 'MANUAL' THEN RETURN NEW; END IF;
  IF v_source = 'SALARY' AND EXISTS (SELECT 1 FROM salary_payment_voids v WHERE v.salary_payment_id = v_payment) THEN RETURN NEW; END IF;
  IF v_source = 'PURCHASE' AND EXISTS (SELECT 1 FROM purchase_invoice_voids v WHERE v.invoice_id = v_invoice) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'expense_voids: a salary or purchase expense is voided only through its own module';
END;
$$;

ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON inventory_items USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE purchase_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON purchase_invoices USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE purchase_invoice_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_invoice_voids FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON purchase_invoice_voids USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_batches USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_movements USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE visit_consumables ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit_consumables FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON visit_consumables USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON inventory_items TO clinic_os_app;
GRANT SELECT, INSERT ON purchase_invoices, purchase_invoice_voids, stock_batches, stock_movements TO clinic_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON visit_consumables TO clinic_os_app;
REVOKE DELETE, TRUNCATE ON inventory_items, purchase_invoices, purchase_invoice_voids, stock_batches, stock_movements FROM clinic_os_app;
REVOKE UPDATE ON purchase_invoices, purchase_invoice_voids, stock_batches, stock_movements FROM clinic_os_app;
REVOKE TRUNCATE ON visit_consumables FROM clinic_os_app;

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
      WHEN 'purchase_invoice_voids' THEN (SELECT i.branch_id FROM purchase_invoices i WHERE i.id = (v_row->>'invoice_id')::uuid)
      WHEN 'visit_consumables' THEN (SELECT branch_id FROM visits WHERE id = (v_row->>'visit_id')::uuid)
      WHEN 'salary_payment_voids' THEN (SELECT p.branch_id FROM salary_payments p WHERE p.id = (v_row->>'salary_payment_id')::uuid)
      WHEN 'staff_links' THEN (SELECT s.branch_id FROM staff_members s WHERE s.id = (v_row->>'staff_member_id')::uuid)
      WHEN 'staff_consents' THEN (SELECT s.branch_id FROM staff_members s WHERE s.id = (v_row->>'staff_member_id')::uuid)
      WHEN 'staff_link_refusals' THEN (SELECT s.branch_id FROM staff_members s WHERE s.id = (v_row->>'staff_member_id')::uuid)
      WHEN 'attendance_request_decisions' THEN (SELECT r.branch_id FROM attendance_requests r WHERE r.id = (v_row->>'request_id')::uuid)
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

CREATE TRIGGER inventory_items_audit AFTER INSERT OR UPDATE OR DELETE ON inventory_items FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER purchase_invoices_audit AFTER INSERT OR UPDATE OR DELETE ON purchase_invoices FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER purchase_invoice_voids_audit AFTER INSERT OR UPDATE OR DELETE ON purchase_invoice_voids FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER stock_batches_audit AFTER INSERT OR UPDATE OR DELETE ON stock_batches FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER stock_movements_audit AFTER INSERT OR UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER visit_consumables_audit AFTER INSERT OR UPDATE OR DELETE ON visit_consumables FOR EACH ROW EXECUTE FUNCTION audit_row_change();
