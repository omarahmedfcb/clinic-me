-- ATTENDANCE-DESIGN v2 (the #319 preview rulings, 2026-11-24): staff without logins, each with one device-bound link; sessions with
-- their selfie, location and face flag; marks and requests insert-only; salary payments locking a month, voided by the owner.
CREATE TYPE "AttendanceMode" AS ENUM ('LINK', 'ADMIN');
CREATE TYPE "AttendanceFaceMatch" AS ENUM ('MATCHED', 'MISMATCH');
CREATE TYPE "AttendanceDayState" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'REST', 'HOLIDAY', 'LEAVE');
CREATE TYPE "AttendanceMarkKind" AS ENUM ('STATE', 'HOLIDAY', 'CHECK_IN_SET', 'CHECK_OUT_SET', 'EXCUSE_LATENESS', 'WITHDRAW');
CREATE TYPE "AttendanceRequestKind" AS ENUM ('LEAVE', 'LATE');
CREATE TYPE "AttendanceRequestDecision" AS ENUM ('APPROVED', 'REJECTED');
CREATE TYPE "StaffLinkRefusalReason" AS ENUM ('UNKNOWN_TOKEN', 'REVOKED', 'OTHER_DEVICE', 'THROTTLED', 'INACTIVE', 'NO_CONSENT', 'NOT_ENROLLED',
  'LOCATION_REFUSED', 'LOCATION_UNAVAILABLE', 'LOCATION_INACCURATE', 'OUTSIDE_RADIUS', 'NO_POINT', 'CAMERA_REFUSED', 'NO_FACE');

ALTER TABLE "branches" ADD COLUMN "attendance_latitude" DECIMAL(9,6), ADD COLUMN "attendance_longitude" DECIMAL(9,6),
  ADD COLUMN "attendance_radius_m" INTEGER NOT NULL DEFAULT 200,
  ADD COLUMN "attendance_week_days" SMALLINT NOT NULL DEFAULT 6,
  ADD COLUMN "attendance_closed_weekdays" SMALLINT[] NOT NULL DEFAULT '{5}',
  ADD CONSTRAINT "branches_attendance_radius_range" CHECK ("attendance_radius_m" BETWEEN 25 AND 5000),
  ADD CONSTRAINT "branches_attendance_week" CHECK ("attendance_week_days" IN (5, 6) AND cardinality("attendance_closed_weekdays") = 7 - "attendance_week_days"
    AND 0 <= ALL ("attendance_closed_weekdays") AND 6 >= ALL ("attendance_closed_weekdays"));

CREATE TABLE "staff_members" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "whatsapp_e164" TEXT NOT NULL,
    "shift_start" TIME(0) NOT NULL,
    "shift_end" TIME(0) NOT NULL,
    "rest_weekday" SMALLINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "face_descriptor" REAL[],
    "face_photo_key" TEXT,
    "enrolled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "staff_members_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_members_shift" CHECK ("shift_end" > "shift_start"),
    CONSTRAINT "staff_members_rest_weekday" CHECK ("rest_weekday" BETWEEN 0 AND 6),
    CONSTRAINT "staff_members_name" CHECK (btrim("full_name") <> '' AND char_length("full_name") <= 120),
    CONSTRAINT "staff_members_whatsapp" CHECK ("whatsapp_e164" ~ '^\+[1-9][0-9]{6,14}$'),
    CONSTRAINT "staff_members_enrolment" CHECK ((coalesce(cardinality("face_descriptor"), 0) = 0) = ("enrolled_at" IS NULL)
      AND coalesce(cardinality("face_descriptor"), 0) IN (0, 128) AND ("enrolled_at" IS NULL) = ("face_photo_key" IS NULL))
);
CREATE UNIQUE INDEX "staff_members_tenant_id_id_key" ON "staff_members"("tenant_id", "id");
CREATE INDEX "staff_members_tenant_id_branch_id_idx" ON "staff_members"("tenant_id", "branch_id");
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "staff_links" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_member_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "device_hash" TEXT,
    "bound_at" TIMESTAMPTZ(6),
    "issued_by_user_id" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_links_bound" CHECK (("device_hash" IS NULL) = ("bound_at" IS NULL)),
    CONSTRAINT "staff_links_hash_shape" CHECK ("token_hash" ~ '^[0-9a-f]{64}$' AND ("device_hash" IS NULL OR "device_hash" ~ '^[0-9a-f]{64}$'))
);
CREATE UNIQUE INDEX "staff_links_token_hash_key" ON "staff_links"("token_hash");
CREATE UNIQUE INDEX "staff_links_one_live" ON "staff_links"("staff_member_id") WHERE "revoked_at" IS NULL;
CREATE UNIQUE INDEX "staff_links_tenant_id_id_key" ON "staff_links"("tenant_id", "id");
ALTER TABLE "staff_links" ADD CONSTRAINT "staff_links_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_links" ADD CONSTRAINT "staff_links_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_links" ADD CONSTRAINT "staff_links_issued_by_fkey" FOREIGN KEY ("issued_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "staff_consents" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_member_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "text_version" TEXT NOT NULL,
    "ip_address" TEXT NOT NULL,
    "user_agent" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_consents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_consents_bounded" CHECK (char_length("ip_address") <= 64 AND char_length("user_agent") <= 300 AND char_length("text_version") <= 40)
);
CREATE INDEX "staff_consents_tenant_id_staff_member_id_idx" ON "staff_consents"("tenant_id", "staff_member_id");
ALTER TABLE "staff_consents" ADD CONSTRAINT "staff_consents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_consents" ADD CONSTRAINT "staff_consents_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_consents" ADD CONSTRAINT "staff_consents_link_fkey" FOREIGN KEY ("tenant_id", "link_id") REFERENCES "staff_links"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance_sessions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_member_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "clinic_date" DATE NOT NULL,
    "checked_in_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "checked_out_at" TIMESTAMPTZ(6),
    "in_mode" "AttendanceMode" NOT NULL,
    "in_actor_user_id" UUID NOT NULL,
    "in_link_id" UUID,
    "in_latitude" DECIMAL(9,6), "in_longitude" DECIMAL(9,6), "in_accuracy_m" INTEGER, "in_distance_m" INTEGER,
    "in_selfie_key" TEXT, "in_face_match" "AttendanceFaceMatch", "in_face_distance" DECIMAL(5,4),
    "in_ip" TEXT NOT NULL, "in_user_agent" TEXT NOT NULL,
    "out_mode" "AttendanceMode",
    "out_actor_user_id" UUID,
    "out_link_id" UUID,
    "out_latitude" DECIMAL(9,6), "out_longitude" DECIMAL(9,6), "out_accuracy_m" INTEGER, "out_distance_m" INTEGER,
    "out_selfie_key" TEXT, "out_face_match" "AttendanceFaceMatch", "out_face_distance" DECIMAL(5,4),
    "out_ip" TEXT, "out_user_agent" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_sessions_out_after_in" CHECK ("checked_out_at" IS NULL OR "checked_out_at" >= "checked_in_at"),
    CONSTRAINT "attendance_sessions_out_complete" CHECK (("checked_out_at" IS NULL) = ("out_mode" IS NULL) AND ("checked_out_at" IS NULL) = ("out_actor_user_id" IS NULL)),
    CONSTRAINT "attendance_sessions_link_press" CHECK (("in_mode" = 'LINK') = ("in_link_id" IS NOT NULL AND "in_face_match" IS NOT NULL)
      AND ("out_mode" IS NULL OR ("out_mode" = 'LINK') = ("out_link_id" IS NOT NULL AND "out_face_match" IS NOT NULL)))
);
CREATE UNIQUE INDEX "attendance_sessions_one_open" ON "attendance_sessions"("staff_member_id") WHERE "checked_out_at" IS NULL;
CREATE INDEX "attendance_sessions_tenant_id_branch_id_clinic_date_idx" ON "attendance_sessions"("tenant_id", "branch_id", "clinic_date");
CREATE INDEX "attendance_sessions_checked_in_at_idx" ON "attendance_sessions"("checked_in_at");
CREATE UNIQUE INDEX "attendance_sessions_tenant_id_id_key" ON "attendance_sessions"("tenant_id", "id");
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_in_link_fkey" FOREIGN KEY ("tenant_id", "in_link_id") REFERENCES "staff_links"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_out_link_fkey" FOREIGN KEY ("tenant_id", "out_link_id") REFERENCES "staff_links"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_member_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" "AttendanceRequestKind" NOT NULL,
    "clinic_date" DATE NOT NULL,
    "expected_time" TIME(0),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_requests_shape" CHECK (("kind" = 'LATE') = ("expected_time" IS NOT NULL)),
    CONSTRAINT "attendance_requests_note" CHECK ("note" IS NULL OR char_length("note") <= 300)
);
CREATE INDEX "attendance_requests_tenant_id_branch_id_idx" ON "attendance_requests"("tenant_id", "branch_id");
CREATE UNIQUE INDEX "attendance_requests_tenant_id_id_key" ON "attendance_requests"("tenant_id", "id");
ALTER TABLE "attendance_requests" ADD CONSTRAINT "attendance_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_requests" ADD CONSTRAINT "attendance_requests_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_requests" ADD CONSTRAINT "attendance_requests_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance_marks" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_member_id" UUID,
    "branch_id" UUID NOT NULL,
    "clinic_date" DATE NOT NULL,
    "kind" "AttendanceMarkKind" NOT NULL,
    "state" "AttendanceDayState",
    "at" TIMESTAMPTZ(6),
    "withdraws_mark_id" UUID,
    "session_id" UUID,
    "request_id" UUID,
    "note" TEXT,
    "marked_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_marks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_marks_shape" CHECK (
      ("kind" = 'STATE' AND "staff_member_id" IS NOT NULL AND "state" IS NOT NULL AND "at" IS NULL AND "session_id" IS NULL AND "withdraws_mark_id" IS NULL)
      OR ("kind" = 'HOLIDAY' AND "staff_member_id" IS NULL AND "state" IS NULL AND "at" IS NULL AND "session_id" IS NULL AND "withdraws_mark_id" IS NULL)
      OR ("kind" IN ('CHECK_IN_SET', 'CHECK_OUT_SET') AND "staff_member_id" IS NOT NULL AND "session_id" IS NOT NULL AND "at" IS NOT NULL AND "state" IS NULL)
      OR ("kind" = 'EXCUSE_LATENESS' AND "staff_member_id" IS NOT NULL AND "state" IS NULL AND "at" IS NOT NULL AND "session_id" IS NULL AND "withdraws_mark_id" IS NULL)
      OR ("kind" = 'WITHDRAW' AND "withdraws_mark_id" IS NOT NULL AND "state" IS NULL AND "at" IS NULL)
    ),
    CONSTRAINT "attendance_marks_note" CHECK ("note" IS NULL OR char_length("note") <= 300)
);
CREATE INDEX "attendance_marks_tenant_id_branch_id_clinic_date_idx" ON "attendance_marks"("tenant_id", "branch_id", "clinic_date");
CREATE UNIQUE INDEX "attendance_marks_tenant_id_id_key" ON "attendance_marks"("tenant_id", "id");
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_withdraws_fkey" FOREIGN KEY ("tenant_id", "withdraws_mark_id") REFERENCES "attendance_marks"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_session_fkey" FOREIGN KEY ("tenant_id", "session_id") REFERENCES "attendance_sessions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_request_fkey" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "attendance_requests"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_marks" ADD CONSTRAINT "attendance_marks_marked_by_fkey" FOREIGN KEY ("marked_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance_request_decisions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "decision" "AttendanceRequestDecision" NOT NULL,
    "note" TEXT,
    "mark_id" UUID,
    "decided_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_request_decisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_request_decisions_reasoned" CHECK (("decision" = 'APPROVED') = ("mark_id" IS NOT NULL)
      AND ("decision" = 'APPROVED' OR btrim(coalesce("note", '')) <> '') AND ("note" IS NULL OR char_length("note") <= 300))
);
CREATE UNIQUE INDEX "attendance_request_decisions_request_id_key" ON "attendance_request_decisions"("request_id");
CREATE UNIQUE INDEX "attendance_request_decisions_tenant_id_request_id_key" ON "attendance_request_decisions"("tenant_id", "request_id");
ALTER TABLE "attendance_request_decisions" ADD CONSTRAINT "attendance_request_decisions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_request_decisions" ADD CONSTRAINT "attendance_request_decisions_request_fkey" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "attendance_requests"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_request_decisions" ADD CONSTRAINT "attendance_request_decisions_mark_fkey" FOREIGN KEY ("tenant_id", "mark_id") REFERENCES "attendance_marks"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_request_decisions" ADD CONSTRAINT "attendance_request_decisions_decided_by_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "staff_link_refusals" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "staff_member_id" UUID,
    "reason_class" "StaffLinkRefusalReason" NOT NULL,
    "ip_address" TEXT NOT NULL,
    "user_agent" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_link_refusals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_link_refusals_bounded" CHECK (char_length("user_agent") <= 300 AND char_length("ip_address") <= 64)
);
CREATE INDEX "staff_link_refusals_tenant_id_created_at_idx" ON "staff_link_refusals"("tenant_id", "created_at");
ALTER TABLE "staff_link_refusals" ADD CONSTRAINT "staff_link_refusals_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_link_refusals" ADD CONSTRAINT "staff_link_refusals_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "salary_payments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_member_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "salary_minor" INTEGER NOT NULL,
    "working_days" INTEGER NOT NULL,
    "day_wage_minor" INTEGER NOT NULL,
    "hourly_rate_minor" INTEGER NOT NULL,
    "late_minutes" INTEGER NOT NULL,
    "absent_days" INTEGER NOT NULL,
    "overtime_minutes" INTEGER NOT NULL,
    "multiplier" DECIMAL(4,2) NOT NULL,
    "overtime_minor" INTEGER NOT NULL,
    "absence_minor" INTEGER NOT NULL,
    "lateness_minor" INTEGER NOT NULL,
    "computed_minor" INTEGER NOT NULL,
    "paid_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "issued_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "salary_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "salary_payments_month_first" CHECK (extract(day FROM "month") = 1),
    CONSTRAINT "salary_payments_amounts" CHECK ("salary_minor" >= 0 AND "paid_minor" > 0 AND "overtime_minor" >= 0 AND "absence_minor" >= 0
      AND "lateness_minor" >= 0 AND "working_days" >= 0 AND "day_wage_minor" >= 0 AND "hourly_rate_minor" >= 0 AND "multiplier" > 0
      AND "late_minutes" >= 0 AND "absent_days" >= 0 AND "overtime_minutes" >= 0)
);
CREATE UNIQUE INDEX "salary_payments_tenant_id_id_key" ON "salary_payments"("tenant_id", "id");
CREATE INDEX "salary_payments_tenant_id_staff_member_id_month_idx" ON "salary_payments"("tenant_id", "staff_member_id", "month");
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_staff_fkey" FOREIGN KEY ("tenant_id", "staff_member_id") REFERENCES "staff_members"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_issued_by_fkey" FOREIGN KEY ("issued_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER salary_payments_stamp_currency BEFORE INSERT ON salary_payments FOR EACH ROW EXECUTE FUNCTION stamp_currency();

CREATE TABLE "salary_payment_voids" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "salary_payment_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "voided_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "salary_payment_voids_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "salary_payment_voids_reason_given" CHECK (btrim("reason") <> '' AND char_length("reason") <= 300)
);
CREATE UNIQUE INDEX "salary_payment_voids_salary_payment_id_key" ON "salary_payment_voids"("salary_payment_id");
CREATE UNIQUE INDEX "salary_payment_voids_tenant_id_salary_payment_id_key" ON "salary_payment_voids"("tenant_id", "salary_payment_id");
ALTER TABLE "salary_payment_voids" ADD CONSTRAINT "salary_payment_voids_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "salary_payment_voids" ADD CONSTRAINT "salary_payment_voids_payment_fkey" FOREIGN KEY ("tenant_id", "salary_payment_id") REFERENCES "salary_payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "salary_payment_voids" ADD CONSTRAINT "salary_payment_voids_voided_by_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_salary_payment_fkey" FOREIGN KEY ("tenant_id", "salary_payment_id") REFERENCES "salary_payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION guard_staff_link_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.tenant_id, NEW.staff_member_id, NEW.token_hash, NEW.issued_by_user_id, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.staff_member_id, OLD.token_hash, OLD.issued_by_user_id, OLD.created_at)
     OR (OLD.device_hash IS NOT NULL AND NEW.device_hash IS DISTINCT FROM OLD.device_hash)
     OR (OLD.bound_at IS NOT NULL AND NEW.bound_at IS DISTINCT FROM OLD.bound_at)
     OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
    RAISE EXCEPTION 'staff_links_set_once: a link binds to one device and is revoked once' USING ERRCODE = 'check_violation', CONSTRAINT = 'staff_links_set_once';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER staff_links_update BEFORE UPDATE ON staff_links FOR EACH ROW EXECUTE FUNCTION guard_staff_link_update();

CREATE FUNCTION attendance_month_locked(p_staff uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM salary_payments p WHERE p.staff_member_id = p_staff AND p.month = date_trunc('month', p_day)::date
                   AND NOT EXISTS (SELECT 1 FROM salary_payment_voids v WHERE v.salary_payment_id = p.id));
$$;
CREATE FUNCTION refuse_attendance_in_locked_month() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_staff uuid := NEW.staff_member_id;
  v_day date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.checked_out_at IS NOT DISTINCT FROM OLD.checked_out_at THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'salary_payments' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.staff_member_id::text || NEW.month::text, 0));
    v_day := NEW.month;
  ELSE
    v_day := NEW.clinic_date;
  END IF;
  IF v_staff IS NOT NULL AND attendance_month_locked(v_staff, v_day) THEN
    RAISE EXCEPTION 'attendance_month_locked: % in a paid month', TG_TABLE_NAME USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_month_locked';
  END IF;
  IF TG_TABLE_NAME = 'attendance_marks' THEN
    IF NEW.staff_member_id IS NULL AND EXISTS (SELECT 1 FROM staff_members s WHERE s.branch_id = NEW.branch_id AND attendance_month_locked(s.id, NEW.clinic_date)) THEN
      RAISE EXCEPTION 'attendance_month_locked: a branch mark in a paid month' USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_month_locked';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attendance_sessions_lock BEFORE INSERT OR UPDATE ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION refuse_attendance_in_locked_month();
CREATE TRIGGER attendance_marks_lock BEFORE INSERT ON attendance_marks FOR EACH ROW EXECUTE FUNCTION refuse_attendance_in_locked_month();
CREATE TRIGGER salary_payments_lock BEFORE INSERT ON salary_payments FOR EACH ROW EXECUTE FUNCTION refuse_attendance_in_locked_month();

CREATE FUNCTION guard_attendance_session_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.staff_member_id, NEW.branch_id, NEW.clinic_date, NEW.checked_in_at, NEW.in_mode, NEW.in_actor_user_id, NEW.in_link_id, NEW.in_distance_m,
      NEW.in_face_match, NEW.in_face_distance, NEW.in_ip, NEW.in_user_agent)
     IS DISTINCT FROM (OLD.staff_member_id, OLD.branch_id, OLD.clinic_date, OLD.checked_in_at, OLD.in_mode, OLD.in_actor_user_id, OLD.in_link_id, OLD.in_distance_m,
      OLD.in_face_match, OLD.in_face_distance, OLD.in_ip, OLD.in_user_agent)
     OR (NEW.in_latitude IS DISTINCT FROM OLD.in_latitude AND NEW.in_latitude IS NOT NULL)
     OR (NEW.in_longitude IS DISTINCT FROM OLD.in_longitude AND NEW.in_longitude IS NOT NULL)
     OR (NEW.in_accuracy_m IS DISTINCT FROM OLD.in_accuracy_m AND NEW.in_accuracy_m IS NOT NULL)
     OR (NEW.in_selfie_key IS DISTINCT FROM OLD.in_selfie_key AND NEW.in_selfie_key IS NOT NULL) THEN
    RAISE EXCEPTION 'attendance_sessions_in_fixed: a check-in is never changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_sessions_in_fixed';
  END IF;
  IF OLD.checked_out_at IS NOT NULL AND (
       (NEW.checked_out_at, NEW.out_mode, NEW.out_actor_user_id, NEW.out_link_id, NEW.out_distance_m, NEW.out_face_match, NEW.out_face_distance, NEW.out_ip, NEW.out_user_agent)
       IS DISTINCT FROM (OLD.checked_out_at, OLD.out_mode, OLD.out_actor_user_id, OLD.out_link_id, OLD.out_distance_m, OLD.out_face_match, OLD.out_face_distance, OLD.out_ip, OLD.out_user_agent)
       OR (NEW.out_latitude IS DISTINCT FROM OLD.out_latitude AND NEW.out_latitude IS NOT NULL)
       OR (NEW.out_longitude IS DISTINCT FROM OLD.out_longitude AND NEW.out_longitude IS NOT NULL)
       OR (NEW.out_accuracy_m IS DISTINCT FROM OLD.out_accuracy_m AND NEW.out_accuracy_m IS NOT NULL)
       OR (NEW.out_selfie_key IS DISTINCT FROM OLD.out_selfie_key AND NEW.out_selfie_key IS NOT NULL)) THEN
    RAISE EXCEPTION 'attendance_sessions_out_once: a check-out is set once' USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_sessions_out_once';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attendance_sessions_update BEFORE UPDATE ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION guard_attendance_session_update();

CREATE OR REPLACE FUNCTION refuse_voiding_a_module_expense() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_source "ExpenseSource";
  v_payment uuid;
BEGIN
  SELECT source, salary_payment_id INTO v_source, v_payment FROM expenses WHERE id = NEW.expense_id;
  IF v_source = 'MANUAL' THEN RETURN NEW; END IF;
  IF v_source = 'SALARY' AND EXISTS (SELECT 1 FROM salary_payment_voids v WHERE v.salary_payment_id = v_payment) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'expense_voids: a salary or purchase expense is voided only through its own module';
END;
$$;

CREATE FUNCTION resolve_staff_link(p_token_hash text)
RETURNS TABLE (link_id uuid, tenant_id uuid, staff_member_id uuid, device_hash text, revoked boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT l.id, l.tenant_id, l.staff_member_id, l.device_hash, l.revoked_at IS NOT NULL FROM staff_links l WHERE l.token_hash = p_token_hash;
$$;
ALTER FUNCTION resolve_staff_link(text) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION resolve_staff_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_staff_link(text) TO clinic_os_app;
GRANT SELECT ON staff_links TO clinic_os_definer;
CREATE POLICY definer_reads ON staff_links FOR SELECT TO clinic_os_definer USING (true);

CREATE FUNCTION record_staff_link_refusal(p_tenant_id uuid, p_staff_member_id uuid, p_reason "StaffLinkRefusalReason", p_ip text, p_user_agent text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor text := current_setting('app.current_actor_id', true);
  v_ip text := current_setting('app.current_ip', true);
  v_ua text := current_setting('app.current_user_agent', true);
  v_address text := left(coalesce(NULLIF(p_ip, ''), 'unknown'), 64);
  v_agent text := left(coalesce(NULLIF(p_user_agent, ''), 'unknown'), 300);
BEGIN
  PERFORM set_config('app.current_actor_id', system_actor_id()::text, true);
  PERFORM set_config('app.current_ip', v_address, true);
  PERFORM set_config('app.current_user_agent', v_agent, true);
  INSERT INTO staff_link_refusals (tenant_id, staff_member_id, reason_class, ip_address, user_agent)
  VALUES (p_tenant_id, p_staff_member_id, p_reason, v_address, v_agent);
  PERFORM set_config('app.current_actor_id', COALESCE(v_actor, ''), true);
  PERFORM set_config('app.current_ip', COALESCE(v_ip, ''), true);
  PERFORM set_config('app.current_user_agent', COALESCE(v_ua, ''), true);
END;
$$;
GRANT INSERT ON staff_link_refusals TO clinic_os_definer;
GRANT SELECT ON staff_members TO clinic_os_definer;
CREATE POLICY definer_reads ON staff_members FOR SELECT TO clinic_os_definer USING (true);
CREATE POLICY definer_writes ON staff_link_refusals FOR INSERT TO clinic_os_definer WITH CHECK (true);
ALTER FUNCTION record_staff_link_refusal(uuid, uuid, "StaffLinkRefusalReason", text, text) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION record_staff_link_refusal(uuid, uuid, "StaffLinkRefusalReason", text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_staff_link_refusal(uuid, uuid, "StaffLinkRefusalReason", text, text) TO clinic_os_app;

CREATE FUNCTION clear_attendance_positions(p_before timestamptz)
RETURNS TABLE (session_id uuid, selfie_key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor text := current_setting('app.current_actor_id', true);
BEGIN
  PERFORM set_config('app.current_actor_id', system_actor_id()::text, true);
  RETURN QUERY
  WITH cleared AS (
    SELECT s.id, s.in_selfie_key, s.out_selfie_key FROM attendance_sessions s
     WHERE s.checked_in_at < p_before
       AND (s.in_latitude IS NOT NULL OR s.in_longitude IS NOT NULL OR s.in_accuracy_m IS NOT NULL OR s.in_selfie_key IS NOT NULL
         OR s.out_latitude IS NOT NULL OR s.out_longitude IS NOT NULL OR s.out_accuracy_m IS NOT NULL OR s.out_selfie_key IS NOT NULL)
     FOR UPDATE
  ), updated AS (
    UPDATE attendance_sessions s SET in_latitude = NULL, in_longitude = NULL, in_accuracy_m = NULL, in_selfie_key = NULL,
      out_latitude = NULL, out_longitude = NULL, out_accuracy_m = NULL, out_selfie_key = NULL
      FROM cleared c WHERE s.id = c.id RETURNING s.id
  )
  SELECT c.id, k.key FROM cleared c JOIN updated u ON u.id = c.id CROSS JOIN LATERAL (VALUES (c.in_selfie_key), (c.out_selfie_key)) AS k(key);
  PERFORM set_config('app.current_actor_id', COALESCE(v_actor, ''), true);
END;
$$;
ALTER FUNCTION clear_attendance_positions(timestamptz) OWNER TO clinic_os_definer;
REVOKE ALL ON FUNCTION clear_attendance_positions(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION clear_attendance_positions(timestamptz) TO clinic_os_app;
GRANT SELECT, UPDATE ON attendance_sessions TO clinic_os_definer;
CREATE POLICY definer_clears ON attendance_sessions FOR ALL TO clinic_os_definer USING (true) WITH CHECK (true);

ALTER TABLE staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_members FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staff_members USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE staff_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_links FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staff_links USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE staff_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staff_consents USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance_sessions USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE attendance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance_requests USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE attendance_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance_marks USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE attendance_request_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_request_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance_request_decisions USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE staff_link_refusals ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_link_refusals FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staff_link_refusals USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE salary_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_payments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON salary_payments USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE salary_payment_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_payment_voids FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON salary_payment_voids USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON staff_members, staff_links, attendance_sessions TO clinic_os_app;
GRANT SELECT, INSERT ON staff_consents, attendance_requests, attendance_marks, attendance_request_decisions, salary_payments, salary_payment_voids TO clinic_os_app;
REVOKE DELETE, TRUNCATE ON staff_members, staff_links, staff_consents, attendance_sessions, attendance_requests, attendance_marks, attendance_request_decisions,
  salary_payments, salary_payment_voids FROM clinic_os_app;
REVOKE UPDATE ON staff_consents, attendance_requests, attendance_marks, attendance_request_decisions, salary_payments, salary_payment_voids FROM clinic_os_app;
REVOKE ALL ON staff_link_refusals FROM clinic_os_app;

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

CREATE TRIGGER staff_members_audit AFTER INSERT OR UPDATE OR DELETE ON staff_members FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER staff_links_audit AFTER INSERT OR UPDATE OR DELETE ON staff_links FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER staff_consents_audit AFTER INSERT OR UPDATE OR DELETE ON staff_consents FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER attendance_sessions_audit AFTER INSERT OR UPDATE OR DELETE ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER attendance_requests_audit AFTER INSERT OR UPDATE OR DELETE ON attendance_requests FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER attendance_marks_audit AFTER INSERT OR UPDATE OR DELETE ON attendance_marks FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER attendance_request_decisions_audit AFTER INSERT OR UPDATE OR DELETE ON attendance_request_decisions FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER staff_link_refusals_audit AFTER INSERT OR UPDATE OR DELETE ON staff_link_refusals FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER salary_payments_audit AFTER INSERT OR UPDATE OR DELETE ON salary_payments FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER salary_payment_voids_audit AFTER INSERT OR UPDATE OR DELETE ON salary_payment_voids FOR EACH ROW EXECUTE FUNCTION audit_row_change();
