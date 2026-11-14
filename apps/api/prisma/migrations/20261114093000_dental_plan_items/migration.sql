-- CHARTS-DESIGN §4.6 (D2): the dental treatment plan. An item is priced when planned and moves PLANNED → DONE | CANCELLED (and a
-- mistaken DONE back to PLANNED) only as the guard trigger allows; every change is an append-only event with its actor and visit.
CREATE TYPE "DentalPlanStatus" AS ENUM ('PLANNED', 'DONE', 'CANCELLED');
CREATE TYPE "DentalPlanEventType" AS ENUM ('PLANNED', 'REPRICED', 'DONE', 'CANCELLED', 'REVERTED');

CREATE TABLE "dental_plan_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "tooth" TEXT NOT NULL,
    "surfaces" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "service_id" UUID NOT NULL,
    "price_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "DentalPlanStatus" NOT NULL DEFAULT 'PLANNED',
    "planned_visit_id" UUID NOT NULL,
    "done_visit_id" UUID,
    "done_procedure_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "dental_plan_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dental_plan_items_tooth_fdi" CHECK ("tooth" ~ '^([1-4][1-8]|[5-8][1-5])$'),
    CONSTRAINT "dental_plan_items_surfaces_known" CHECK ("surfaces" <@ ARRAY['M', 'D', 'O', 'B', 'L']::TEXT[]),
    CONSTRAINT "dental_plan_items_price_not_negative" CHECK ("price_minor" >= 0),
    CONSTRAINT "dental_plan_items_done_has_its_procedure" CHECK (
      ("status" = 'DONE' AND "done_visit_id" IS NOT NULL AND "done_procedure_id" IS NOT NULL)
      OR ("status" <> 'DONE' AND "done_visit_id" IS NULL AND "done_procedure_id" IS NULL)
    )
);
CREATE UNIQUE INDEX "dental_plan_items_done_procedure_id_key" ON "dental_plan_items"("done_procedure_id");
CREATE INDEX "dental_plan_items_tenant_id_patient_id_idx" ON "dental_plan_items"("tenant_id", "patient_id");
ALTER TABLE "dental_plan_items" ADD CONSTRAINT "dental_plan_items_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_items" ADD CONSTRAINT "dental_plan_items_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_items" ADD CONSTRAINT "dental_plan_items_service_id_fkey"
    FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_items" ADD CONSTRAINT "dental_plan_items_planned_visit_id_fkey"
    FOREIGN KEY ("planned_visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_items" ADD CONSTRAINT "dental_plan_items_done_visit_id_fkey"
    FOREIGN KEY ("done_visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_items" ADD CONSTRAINT "dental_plan_items_done_procedure_id_fkey"
    FOREIGN KEY ("done_procedure_id") REFERENCES "visit_procedures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "dental_plan_item_events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "event_type" "DentalPlanEventType" NOT NULL,
    "from_status" "DentalPlanStatus",
    "to_status" "DentalPlanStatus" NOT NULL,
    "price_minor_before" INTEGER,
    "price_minor_after" INTEGER NOT NULL,
    "reason" TEXT,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dental_plan_item_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dental_plan_item_events_reason_given" CHECK (
      "event_type" NOT IN ('CANCELLED', 'REVERTED', 'REPRICED') OR btrim(coalesce("reason", '')) <> ''
    )
);
CREATE INDEX "dental_plan_item_events_tenant_id_item_id_idx" ON "dental_plan_item_events"("tenant_id", "item_id");
ALTER TABLE "dental_plan_item_events" ADD CONSTRAINT "dental_plan_item_events_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_item_events" ADD CONSTRAINT "dental_plan_item_events_item_id_fkey"
    FOREIGN KEY ("item_id") REFERENCES "dental_plan_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_item_events" ADD CONSTRAINT "dental_plan_item_events_visit_id_fkey"
    FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_plan_item_events" ADD CONSTRAINT "dental_plan_item_events_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION dental_plan_item_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_line visit_procedures%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PLANNED' THEN
      RAISE EXCEPTION 'dental_plan_items: an item is planned first, then moved'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'dental_plan_items_born_planned';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'dental_plan_items: a plan item is never deleted; cancel it with a reason'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'dental_plan_items_never_deleted';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.tooth IS DISTINCT FROM OLD.tooth OR NEW.surfaces IS DISTINCT FROM OLD.surfaces
     OR NEW.service_id IS DISTINCT FROM OLD.service_id OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.planned_visit_id IS DISTINCT FROM OLD.planned_visit_id THEN
    RAISE EXCEPTION 'dental_plan_items: what was planned does not change; cancel it and plan again'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'dental_plan_items_fixed';
  END IF;
  IF NOT (
    NEW.status = OLD.status AND OLD.status = 'PLANNED'
    OR (OLD.status = 'PLANNED' AND NEW.status IN ('DONE', 'CANCELLED'))
    OR (OLD.status = 'DONE' AND NEW.status = 'PLANNED')
  ) THEN
    RAISE EXCEPTION 'dental_plan_items: % to % is not a plan move', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'dental_plan_items_transition';
  END IF;
  IF NEW.price_minor IS DISTINCT FROM OLD.price_minor AND NOT (OLD.status = 'PLANNED' AND NEW.status = 'PLANNED') THEN
    RAISE EXCEPTION 'dental_plan_items: the price changes only on a planned item'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'dental_plan_items_price_while_planned';
  END IF;
  IF NEW.status = 'DONE' THEN
    SELECT * INTO v_line FROM visit_procedures WHERE id = NEW.done_procedure_id;
    IF v_line.visit_id IS DISTINCT FROM NEW.done_visit_id OR v_line.service_id IS DISTINCT FROM NEW.service_id
       OR v_line.unit_price_minor IS DISTINCT FROM NEW.price_minor OR v_line.quantity <> 1 THEN
      RAISE EXCEPTION 'dental_plan_items: a done item''s procedure line carries its own visit, service and snapshot price'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'dental_plan_items_done_line_matches';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER dental_plan_items_guard BEFORE INSERT OR UPDATE OR DELETE ON dental_plan_items
  FOR EACH ROW EXECUTE FUNCTION dental_plan_item_guard();

ALTER TABLE dental_plan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE dental_plan_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON dental_plan_items
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE DELETE, TRUNCATE ON dental_plan_items FROM clinic_os_app;
GRANT SELECT, INSERT, UPDATE ON dental_plan_items TO clinic_os_app;
CREATE TRIGGER dental_plan_items_audit AFTER INSERT OR UPDATE OR DELETE ON dental_plan_items
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

ALTER TABLE dental_plan_item_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE dental_plan_item_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON dental_plan_item_events
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE UPDATE, DELETE, TRUNCATE ON dental_plan_item_events FROM clinic_os_app;
GRANT SELECT, INSERT ON dental_plan_item_events TO clinic_os_app;
CREATE TRIGGER dental_plan_item_events_append_only
  BEFORE UPDATE OR DELETE ON dental_plan_item_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER dental_plan_item_events_audit AFTER INSERT OR UPDATE OR DELETE ON dental_plan_item_events
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();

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
