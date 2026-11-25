// An audit row's reach (ruled 2026-10-29): every child table takes its parent's branch, a row
// with no branch is UNSCOPED, BEFORE_BRANCHES is never written, and the sensitive read agrees.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { Prisma } from "../../src/generated/prisma/client.ts";
import { branchPolicyOf } from "../../src/prisma/branch-stamped-models.ts";
import { ALL_BRANCHES } from "../../src/common/branch-scope.ts";
import { branchContext, type BranchContext } from "../../src/common/branch-context.ts";
import { recordSensitiveRead, type AccessContext } from "../../src/modules/clinical/clinical.access.ts";
import { prisma } from "../../src/prisma/client.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

// The database's own writers that name no branch, because the rows they describe have none.
const NO_BRANCH_WRITERS = [
  "audit_bot_credential_change",
  "audit_outbound_message_failure",
  "audit_platform_row_change",
  "audit_tenant_change",
  "audit_user_change",
  "audit_visit_document_link",
  "audit_webhook_failure",
  "audit_whatsapp_connection_change",
  "record_platform_audit",
];

const schema = readFileSync(path.resolve(__dirname, "..", "..", "prisma", "schema.prisma"), "utf8");
const tableOf = (model: string): string => {
  const block = new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, "m").exec(schema)?.[1] ?? "";
  return /@@map\("([^"]+)"\)/.exec(block)?.[1] ?? model;
};

const ownerUrl = (): string => process.env["TEST_OBSERVER_URL"] ?? process.env["DATABASE_URL"] ?? "";

describe("audit scope", () => {
  let clinic: ClinicFixture;
  let client: Client;

  beforeAll(async () => {
    clinic = await seedClinic();
    client = new Client({ connectionString: ownerUrl() });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  // Everything below runs in a transaction that is rolled back: a rollback is not a DELETE, so no
  // append-only row is left behind in clinic_os_test.
  async function rolledBack<T>(work: () => Promise<T>): Promise<T> {
    await client.query("BEGIN");
    try {
      await client.query(
        `SELECT set_config('app.current_tenant_id', $1, true), set_config('app.current_actor_id', $2, true),
                set_config('app.current_branch_id', '', true)`,
        [clinic.tenantId, clinic.userId],
      );
      return await work();
    } finally {
      await client.query("ROLLBACK");
    }
  }

  const refusal = async (sql: string, params: unknown[]): Promise<string> => {
    await client.query("SAVEPOINT probe");
    try {
      await client.query(sql, params);
      return "no error";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      await client.query("ROLLBACK TO SAVEPOINT probe");
    }
  };

  // Every audited table whose branch the registry derives from a parent, read from the schema and the live triggers.
  async function auditedDerivedTables(): Promise<string[]> {
    const tables = Object.values(Prisma.ModelName).filter((model) => typeof branchPolicyOf(model) === "object").map(tableOf);
    const audited = await client.query<{ table: string }>(
      `SELECT DISTINCT c.relname AS table FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
       WHERE p.proname = 'audit_row_change' AND c.relname = ANY($1)`, [tables]);
    return audited.rows.map((r) => r.table).sort();
  }

  test("every audited child table takes its parent's branch, with no branch on the request", async () => {
    const reaches = await rolledBack(async () => {
      const b = randomUUID();
      const ids = { template: randomUUID(), brk: randomUUID(), appt: randomUUID(), event: randomUUID(), visit: randomUUID(),
        revision: randomUUID(), procedure: randomUUID(), charge: randomUUID(), line: randomUUID(), payment: randomUUID(), adjustment: randomUUID(),
        investigation: randomUUID(), section: randomUUID(), sectionRevision: randomUUID(), planItem: randomUUID(), planEvent: randomUUID(),
        expense: randomUUID(), expenseVoid: randomUUID() };
      const t = clinic.tenantId;
      const u = clinic.userId;
      await client.query(
        `INSERT INTO branches (id, tenant_id, name, address, phone, receipt_prefix, invoice_prefix, updated_at)
         VALUES ($1, $2, 'Second', 'Giza', '+201000000009', 'B', 'B', now())`, [b, t]);
      await client.query(
        `INSERT INTO schedule_templates (id, tenant_id, doctor_id, weekday, start_time, end_time, valid_from, updated_at, branch_id)
         VALUES ($1, $2, $3, 1, '09:00', '13:00', '2031-01-01', now(), $4)`, [ids.template, t, clinic.doctorId, b]);
      await client.query(
        `INSERT INTO schedule_breaks (id, tenant_id, schedule_template_id, start_time, end_time, label, updated_at)
         VALUES ($1, $2, $3, '11:00', '11:15', 'tea', now())`, [ids.brk, t, ids.template]);
      await client.query(
        `INSERT INTO appointments (id, tenant_id, patient_id, doctor_id, service_id, scheduled_start, scheduled_end, status, source, created_by, updated_by, updated_at, branch_id)
         VALUES ($1, $2, $3, $4, $5, '2031-01-06T09:00Z', '2031-01-06T09:30Z', 'BOOKED', 'RECEPTION', $6, $6, now(), $7)`,
        [ids.appt, t, clinic.patientId, clinic.doctorId, clinic.serviceId, u, b]);
      await client.query(
        `INSERT INTO appointment_events (id, tenant_id, appointment_id, event_type, actor_user_id) VALUES ($1, $2, $3, 'CREATED', $4)`,
        [ids.event, t, ids.appt, u]);
      await client.query(
        `INSERT INTO visits (id, tenant_id, patient_id, doctor_id, appointment_id, status, created_by, updated_at, branch_id)
         VALUES ($1, $2, $3, $4, $5, 'DRAFT', $6, now(), $7)`, [ids.visit, t, clinic.patientId, clinic.doctorId, ids.appt, u, b]);
      await client.query(
        `INSERT INTO visit_revisions (id, tenant_id, visit_id, changed_fields, previous_values, actor_user_id, reason)
         VALUES ($1, $2, $3, '[]', '{}', $4, 'test')`, [ids.revision, t, ids.visit, u]);
      await client.query(
        `INSERT INTO visit_procedures (id, tenant_id, visit_id, service_id, source, recorded_by_user_id)
         VALUES ($1, $2, $3, $4, 'DOCTOR', $5)`, [ids.procedure, t, ids.visit, clinic.serviceId, u]);
      await client.query(
        `INSERT INTO visit_charges (id, tenant_id, visit_id, patient_id) VALUES ($1, $2, $3, $4)`, [ids.charge, t, ids.visit, clinic.patientId]);
      await client.query(
        `INSERT INTO visit_charge_lines (id, tenant_id, charge_id, name_snapshot, unit_price_minor, source)
         VALUES ($1, $2, $3, 'Consult', 10000, 'AD_HOC')`, [ids.line, t, ids.charge]);
      await client.query(
        `INSERT INTO payments (id, tenant_id, patient_id, amount_minor, method, status, updated_at, charge_id)
         VALUES ($1, $2, $3, 10000, 'CASH', 'PAID', now(), $4)`, [ids.payment, t, clinic.patientId, ids.charge]);
      await client.query(
        `INSERT INTO payment_adjustments (id, tenant_id, payment_id, adjustment_type, amount_minor, reason, actor_user_id, previous_status, new_status)
         VALUES ($1, $2, $3, 'CORRECTION', 0, 'test', $4, 'PAID', 'PAID')`, [ids.adjustment, t, ids.payment, u]);
      await client.query(
        `INSERT INTO visit_investigations (id, tenant_id, visit_id, name, sort_order) VALUES ($1, $2, $3, 'CBC', 1)`,
        [ids.investigation, t, ids.visit]);
      await client.query(
        `INSERT INTO visit_specialty_sections (id, tenant_id, visit_id, doctor_id, code, based_on_version, fields_as_used, updated_at)
         VALUES ($1, $2, $3, $4, 'PAEDIATRICS', 1, '[]', now())`, [ids.section, t, ids.visit, clinic.doctorId]);
      await client.query(
        `INSERT INTO visit_specialty_section_revisions (id, tenant_id, section_id, visit_id, previous_values, reason, actor_user_id)
         VALUES ($1, $2, $3, $4, '{}', 'test', $5)`, [ids.sectionRevision, t, ids.section, ids.visit, u]);
      await client.query(
        `INSERT INTO dental_plan_items (id, tenant_id, patient_id, tooth, service_id, price_minor, currency, planned_visit_id, updated_at)
         VALUES ($1, $2, $3, '16', $4, 10000, 'EGP', $5, now())`, [ids.planItem, t, clinic.patientId, clinic.serviceId, ids.visit]);
      await client.query(
        `INSERT INTO dental_plan_item_events (id, tenant_id, item_id, visit_id, event_type, to_status, price_minor_after, actor_user_id)
         VALUES ($1, $2, $3, $4, 'PLANNED', 'PLANNED', 10000, $5)`, [ids.planEvent, t, ids.planItem, ids.visit, u]);
      await client.query(
        `INSERT INTO expenses (id, tenant_id, branch_id, category_id, amount_minor, expense_date, entered_by_user_id)
         VALUES ($1, $2, $3, (SELECT id FROM expense_categories WHERE tenant_id = $2 AND builtin_key = 'RENT'), 100, '2031-01-06', $4)`, [ids.expense, t, b, u]);
      await client.query(
        `INSERT INTO expense_voids (id, tenant_id, expense_id, reason, voided_by_user_id) VALUES ($1, $2, $3, 'test', $4)`, [ids.expenseVoid, t, ids.expense, u]);
      const staff = randomUUID();
      const payment = randomUUID();
      const paymentVoid = randomUUID();
      const [link, consent, request, decision] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await client.query(`INSERT INTO staff_members (id, tenant_id, branch_id, full_name, whatsapp_e164, shift_start, shift_end, rest_weekday, updated_at)
        VALUES ($1, $2, $3, 'Scope Nurse', '+201000000099', '09:00', '17:00', 5, now())`, [staff, t, b]);
      await client.query(
        `INSERT INTO salary_payments (id, tenant_id, staff_member_id, branch_id, month, salary_minor, working_days, day_wage_minor, hourly_rate_minor, late_minutes, absent_days,
           overtime_minutes, multiplier, overtime_minor, absence_minor, lateness_minor, computed_minor, paid_minor, issued_by_user_id)
         VALUES ($1, $2, $3, $4, '2031-01-01', 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, $5)`, [payment, t, staff, b, u]);
      await client.query(`INSERT INTO salary_payment_voids (id, tenant_id, salary_payment_id, reason, voided_by_user_id) VALUES ($1, $2, $3, 'test', $4)`, [paymentVoid, t, payment, u]);
      await client.query(`INSERT INTO staff_links (id, tenant_id, staff_member_id, token_hash, issued_by_user_id) VALUES ($1, $2, $3, repeat('a', 64), $4)`, [link, t, staff, u]);
      await client.query(`INSERT INTO staff_consents (id, tenant_id, staff_member_id, link_id, text_version, ip_address, user_agent) VALUES ($1, $2, $3, $4, 'v', 'x', 'x')`, [consent, t, staff, link]);
      await client.query(`INSERT INTO attendance_requests (id, tenant_id, staff_member_id, branch_id, kind, clinic_date) VALUES ($1, $2, $3, $4, 'LEAVE', '2031-01-06')`, [request, t, staff, b]);
      await client.query(`INSERT INTO attendance_request_decisions (id, tenant_id, request_id, decision, note, decided_by_user_id) VALUES ($1, $2, $3, 'REJECTED', 'no', $4)`, [decision, t, request, u]);
      const [item, invoice, invoiceVoid, consumable] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await client.query(`INSERT INTO inventory_items (id, tenant_id, name, unit, updated_at) VALUES ($1, $2, 'Scope Gloves', 'box', now())`, [item, t]);
      await client.query(`INSERT INTO purchase_invoices (id, tenant_id, branch_id, supplier_name, supplier_invoice_number, purchased_on, total_minor, entered_by_user_id)
        VALUES ($1, $2, $3, 'Supplier', 'F-1', '2031-01-06', 0, $4)`, [invoice, t, b, u]);
      await client.query(`INSERT INTO purchase_invoice_voids (id, tenant_id, invoice_id, reason, voided_by_user_id) VALUES ($1, $2, $3, 'test', $4)`, [invoiceVoid, t, invoice, u]);
      await client.query(`INSERT INTO visit_consumables (id, tenant_id, visit_id, item_id, quantity) VALUES ($1, $2, $3, $4, 1)`, [consumable, t, ids.visit, item]);
      const refusal = (await client.query<{ id: string }>(`INSERT INTO staff_link_refusals (tenant_id, staff_member_id, reason_class, ip_address, user_agent)
        VALUES ($1, $2, 'OTHER_DEVICE', 'x', 'x') RETURNING id`, [t, staff])).rows[0]!.id;
      const rows = await client.query<{ entity_type: string; scope: string; branch_id: string | null }>(
        `SELECT entity_type, scope::text AS scope, branch_id FROM audit_logs WHERE action = 'CREATE' AND entity_id = ANY($1)`,
        [[ids.brk, ids.event, ids.revision, ids.procedure, ids.line, ids.adjustment, ids.investigation, ids.section, ids.sectionRevision, ids.planItem, ids.planEvent, ids.expenseVoid,
          paymentVoid, link, consent, decision, refusal, invoiceVoid, consumable]]);
      return { b, rows: rows.rows };
    });
    expect(reaches.rows.map((r) => r.entity_type).sort()).toEqual(await auditedDerivedTables());
    for (const row of reaches.rows) expect({ table: row.entity_type, scope: row.scope, branch: row.branch_id }).toEqual({ table: row.entity_type, scope: "ONE_BRANCH", branch: reaches.b });
  });

  test("a change to a branch row, such as allocating a receipt number, is ONE_BRANCH in that branch", async () => {
    const rows = await rolledBack(async () => {
      await client.query("UPDATE branches SET next_receipt_number = next_receipt_number + 1 WHERE id = $1", [clinic.branchId]);
      return (await client.query<{ scope: string; branch_id: string | null }>(
        "SELECT scope::text AS scope, branch_id FROM audit_logs WHERE entity_id = $1 AND action = 'UPDATE' AND created_at = now()",
        [clinic.branchId])).rows;
    });
    expect(rows).toEqual([{ scope: "ONE_BRANCH", branch_id: clinic.branchId }]);
  });

  test("a clinic-level row with no branch on the request is UNSCOPED; with one, ONE_BRANCH in it", async () => {
    const rows = await rolledBack(async () => {
      await client.query("UPDATE patients SET notes = 'a' WHERE id = $1", [clinic.patientId]);
      await client.query("SELECT set_config('app.current_branch_id', $1, true)", [clinic.branchId]);
      await client.query("UPDATE patients SET notes = 'b' WHERE id = $1", [clinic.patientId]);
      // Told apart by what each recorded, never by id: both are minted by Postgres in one millisecond.
      return (await client.query<{ notes: string; scope: string; branch_id: string | null }>(
        `SELECT new_state->>'notes' AS notes, scope::text AS scope, branch_id FROM audit_logs
          WHERE entity_id = $1 AND action = 'UPDATE' AND created_at = now()`,
        [clinic.patientId])).rows;
    });
    const byNotes = Object.fromEntries(rows.map((r) => [r.notes, { scope: r.scope, branch_id: r.branch_id }]));
    expect(rows).toHaveLength(2);
    expect(byNotes).toEqual({ a: { scope: "UNSCOPED", branch_id: null }, b: { scope: "ONE_BRANCH", branch_id: clinic.branchId } });
  });

  test("the database refuses a branch that disagrees with the scope, and any new BEFORE_BRANCHES row", async () => {
    const insert = `INSERT INTO audit_logs (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, ip_address, user_agent, branch_id, scope)
                    VALUES ($1, $2, $3, 'OWNER', 'CREATE', 'patients', $4, 'x', 'x', $5, $6)`;
    const tried = await rolledBack(async () => {
      const row = (branch: string | null, scope: string) => refusal(insert, [randomUUID(), clinic.tenantId, clinic.userId, clinic.patientId, branch, scope]);
      return {
        oneBranchWithoutBranch: await row(null, "ONE_BRANCH"),
        unscopedWithBranch: await row(clinic.branchId, "UNSCOPED"),
        beforeBranches: await row(null, "BEFORE_BRANCHES"),
        unscoped: await row(null, "UNSCOPED"),
        oneBranch: await row(clinic.branchId, "ONE_BRANCH"),
      };
    });
    expect(tried.oneBranchWithoutBranch).toContain("audit_logs_branch_matches_scope");
    expect(tried.unscopedWithBranch).toContain("audit_logs_branch_matches_scope");
    expect(tried.beforeBranches).toContain("BEFORE_BRANCHES is historical only");
    expect(tried).toMatchObject({ unscoped: "no error", oneBranch: "no error" });
  });

  test("every database function that writes an audit row states its scope, or is a named no-branch writer", async () => {
    const writers = (await client.query<{ proname: string; states_scope: boolean }>(
      `SELECT p.proname, p.prosrc ~ '\\mscope\\M' AS states_scope FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosrc ~* 'insert\\s+into\\s+"?audit_logs'`)).rows;
    expect(writers.length).toBeGreaterThan(NO_BRANCH_WRITERS.length);
    const silent = writers.filter((w) => !w.states_scope).map((w) => w.proname).sort();
    expect(silent).toEqual([...NO_BRANCH_WRITERS].sort());
  });

  describe("the sensitive read agrees with the trigger, in the same transaction", () => {
    const context = (selected: string): BranchContext =>
      ({ allowed: [clinic.branchId], selected, isMultiBranch: false, branches: [] });

    const readAndWrite = (selected: string) =>
      branchContext.run(context(selected), () =>
        withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
          const appointmentId = randomUUID();
          const notes = randomUUID();
          const access = { appointmentId, patientId: clinic.patientId, doctorId: clinic.doctorId, status: "BOOKED",
            callerDoctorId: null, fullHistoryVia: null } as unknown as AccessContext;
          await recordSensitiveRead(tx, { tenantId: clinic.tenantId, actor: actorFor(clinic.userId), role: "DOCTOR", membershipId: clinic.membershipId },
            "DOCTOR", access, "SUMMARY");
          await tx.patient.update({ where: { id: clinic.patientId }, data: { notes } });
          // Picked by content, never by id order: the read's id is minted in Node, the trigger's in Postgres.
          return tx.auditLog.findMany({
            where: { entityId: clinic.patientId, OR: [
              { action: "READ_SENSITIVE", newState: { path: ["appointmentId"], equals: appointmentId } },
              { action: "UPDATE", newState: { path: ["notes"], equals: notes } },
            ] },
            select: { action: true, scope: true, branchId: true },
          });
        }));

    test("with one branch selected, both rows are ONE_BRANCH in it", async () => {
      const rows = await readAndWrite(clinic.branchId);
      expect(rows.map((r) => r.action).sort()).toEqual(["READ_SENSITIVE", "UPDATE"]);
      for (const r of rows) expect({ scope: r.scope, branchId: r.branchId }).toEqual({ scope: "ONE_BRANCH", branchId: clinic.branchId });
    });

    test("with no single branch, both rows are UNSCOPED, never dropped", async () => {
      const rows = await readAndWrite(ALL_BRANCHES);
      expect(rows.map((r) => r.action).sort()).toEqual(["READ_SENSITIVE", "UPDATE"]);
      for (const r of rows) expect({ scope: r.scope, branchId: r.branchId }).toEqual({ scope: "UNSCOPED", branchId: null });
    });
  });
});
