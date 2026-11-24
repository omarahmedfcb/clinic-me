-- Reverses 20261123154000_attendance. Refuses while any staff record exists: attendance and salary records are never dropped.
-- The audit function and the module-void rule return to their state before it; audit rows stay.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM staff_members) OR EXISTS (SELECT 1 FROM salary_payments) THEN
    RAISE EXCEPTION 'attendance down refused: staff or salary records exist';
  END IF;
END;
$$;
ALTER TABLE "expenses" DROP CONSTRAINT "expenses_salary_payment_fkey";
DROP FUNCTION clear_attendance_positions(timestamptz);
DROP FUNCTION record_staff_link_refusal(uuid, uuid, "StaffLinkRefusalReason", text, text);
DROP FUNCTION resolve_staff_link(text);
DROP TABLE "salary_payment_voids";
DROP TABLE "salary_payments";
DROP TABLE "staff_link_refusals";
DROP TABLE "attendance_request_decisions";
DROP TABLE "attendance_marks";
DROP TABLE "attendance_requests";
DROP TABLE "attendance_sessions";
DROP TABLE "staff_consents";
DROP TABLE "staff_links";
DROP TABLE "staff_members";
DROP FUNCTION refuse_attendance_in_locked_month();
DROP FUNCTION attendance_month_locked(uuid, date);
DROP FUNCTION guard_attendance_session_update();
DROP FUNCTION guard_staff_link_update();
ALTER TABLE "branches" DROP CONSTRAINT "branches_attendance_radius_range", DROP CONSTRAINT "branches_attendance_week", DROP COLUMN "attendance_latitude",
  DROP COLUMN "attendance_longitude", DROP COLUMN "attendance_radius_m", DROP COLUMN "attendance_week_days", DROP COLUMN "attendance_closed_weekdays";
DROP TYPE "StaffLinkRefusalReason";
DROP TYPE "AttendanceRequestDecision";
DROP TYPE "AttendanceRequestKind";
DROP TYPE "AttendanceMarkKind";
DROP TYPE "AttendanceDayState";
DROP TYPE "AttendanceFaceMatch";
DROP TYPE "AttendanceMode";
CREATE OR REPLACE FUNCTION refuse_voiding_a_module_expense() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT source FROM expenses WHERE id = NEW.expense_id) <> 'MANUAL' THEN
    RAISE EXCEPTION 'expense_voids: a salary or purchase expense is voided only through its own module';
  END IF;
  RETURN NEW;
END;
$$;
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
DELETE FROM _prisma_migrations WHERE migration_name = '20261123154000_attendance';
