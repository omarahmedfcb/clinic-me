import { MembershipRole } from "../generated/prisma/enums.ts";
import { CAPABILITIES, permissionLevel, type Capability } from "./permissions.ts";

/**
 * Where each `own`-level capability is actually enforced — or an explicit admission that it is not.
 *
 * ## Why this file exists
 *
 * `permissions.ts` says plainly that `PermissionGuard` cannot decide `own`: it proves the role has
 * *some* access, and telling `own` from `full` against a specific resource needs the resource in
 * hand. Enforcement therefore lives in a service, somewhere else, out of sight of the matrix.
 *
 * That gap is how this project has now been caught twice, and `PHASE-3.md` Q20 and Q22 name the
 * shape: **a label stood in for a check.** Someone reads `DOCTOR: OWN` in the matrix, concludes the
 * scoping is handled, and it is not — because the matrix is a declaration of intent and nothing
 * makes the code honour it.
 *
 * Two capabilities are declared `OWN` today and enforced by **nothing at all**, because the
 * endpoints that would consume them do not exist yet. That is not a bug — you cannot scope an
 * endpoint you have not written — but it is a trap set for whoever writes them, who will find
 * `OWN` already in the matrix and reasonably assume the work is done.
 *
 * So each one is listed here with a status, and the accompanying spec fails when a capability gains
 * an `own` level and is not classified. The point is that building the reports endpoint now
 * *requires* changing this file, which is the moment to notice the scoping is owed.
 *
 * Same idea as `prisma/tenant-scoped-models.ts`, which this project already trusts for the same
 * reason: a registry the type system forces you to complete beats a convention people remember.
 */
export type OwnEnforcement =
  /** A service narrows the query on this capability, and an integration test asserts the refusal. */
  | { status: "enforced"; where: string; provenBy: string }
  /**
   * No endpoint consumes this capability yet. **The `own` in the matrix is currently a promise
   * nobody keeps** — harmless only for as long as nothing calls it.
   */
  | { status: "no-endpoint-yet"; owed: string };

/**
 * Capabilities that **no route consumes**, with what is owed when one finally does.
 *
 * Widened on 2026-09-01 from `own`-only to *every* level, because the `own`-only version missed the
 * two that matter most. `visits.write` and `prescriptions.write` are `DOCTOR: FULL` and have no
 * endpoint — and `FULL` is the more dangerous label to inherit, because `own` at least reads as
 * "scoping owed" while `FULL` reads as "no scoping needed".
 *
 * The scenario, stated so the next author meets it: **a doctor authoring a visit and a prescription
 * on a colleague's patient.** The audit trail would name them correctly and the record would look
 * entirely legitimate — and unlike a bad read, which leaves a trace to investigate, it leaves a
 * diagnosis in a medical record that another doctor will later act on. There is no code path to it
 * today, because there is no endpoint. There will be one the day somebody writes `POST /visits`,
 * and `FULL` in the matrix will tell them nothing is owed.
 *
 * The check is deliberately **not** written yet. `PHASE-3.md` Q22 rules that you prove the hole is
 * reachable before building the wall, and a guard on an endpoint that does not exist cannot be
 * proven by breaking it — it would be the exact error that ruling names. What is written instead is
 * this entry, which fails the suite the moment the endpoint appears without one.
 */
export const NO_CONSUMER: Record<string, string> = {
  "reports.financial":
    "No reports endpoint (ARCHITECTURE.md §18 cuts the reports screen from the pilot). When built, " +
    "scope a DOCTOR's report to their own data explicitly rather than relying on a WHERE clause " +
    "that happens to be right, and test the refusal.",
  "appointments.overrideSlotConflict":
    "No override path exists. DOCTOR holds `own` here precisely so a doctor cannot force a booking " +
    "into a colleague's diary; narrow the caller before it ships.",
  "visits.write":
    "No visit-write endpoint. **This is the one to be careful with.** DOCTOR: FULL means the guard " +
    "will admit any doctor; the check that a doctor may only author a visit on their OWN " +
    "appointment must be written at the point the clinical record attaches to a patient -- one " +
    "check, at the appointment, covering visit and prescription alike -- and proven by a test that " +
    "a doctor creating a visit on a colleague's appointment gets 404.",
  "prescriptions.write":
    "No prescription-write endpoint. Same check and the same 404 as visits.write: a prescription " +
    "hangs off a visit, so the ownership question is answered once, at the appointment.",
  "patients.merge":
    "No merge endpoint -- ARCHITECTURE.md §18 makes merging a manual DB task for the pilot.",
  "auditLog.read":
    "No audit-viewing UI or endpoint (ARCHITECTURE.md §18: 'No audit viewing UI').",
  "clinicSettings.manage":
    "No settings endpoint -- ARCHITECTURE.md §18 ships a settings JSON edited by the operator.",
  "payments.record":
    "No payments endpoints yet; payments are Phase 4. Money is integer minor units and a payment " +
    "is never edited in place -- adjustments are rows (D2).",
  "payments.adjust":
    "No payments endpoints yet; Phase 4. An adjustment writes a payment_adjustments row rather " +
    "than mutating the payment, and that table is append-only by trigger (D5).",
  "appointments.queueActions":
    "**Consumed by nothing, and it is not simply unbuilt.** PHASE-3.md Q13 ruled that queue actions " +
    "reuse appointments.write rather than take their own capability, and the queue then shipped " +
    "that way -- but this entry was left in the matrix, where it reads as a live rule governing " +
    "the queue. Either wire it or delete it; leaving it is how a future reader concludes queue " +
    "actions are separately gated when they are not.",
  "prescriptions.readExistence":
    "No prescription endpoints yet; Phase 4. Reception may learn that a prescription exists but " +
    "never its items, so this and prescriptions.readItems must stay SEPARATE endpoints with " +
    "separate DTOs (CLAUDE.md), never one response filtered by role.",
  "prescriptions.readItems":
    "No prescription endpoints yet; Phase 4. Doctor-only content -- see prescriptions.readExistence " +
    "for why the two levels cannot share a response object.",
  "followup.readDueDate":
    "No follow-up endpoints; Phase 8 per ARCHITECTURE.md §13.",
};

export const OWN_ENFORCEMENT: Record<string, OwnEnforcement> = {
  "doctorSchedules.manage": {
    status: "enforced",
    where: "modules/schedules/schedules.service.ts resolveWritableDoctor()",
    provenBy: "test/integration/schedules-own-scope.integration.spec.ts",
  },
  "appointments.overrideSlotConflict": {
    status: "no-endpoint-yet",
    owed:
      "No route, service or DTO reads this capability. When an override path is built, the caller " +
      "must be narrowed to their own appointments before it ships -- ARCHITECTURE.md gives DOCTOR " +
      "`own` here precisely so a doctor cannot force a booking into a colleague's diary.",
  },
  "reports.financial": {
    status: "no-endpoint-yet",
    owed:
      "There is no reports endpoint -- ARCHITECTURE.md §18 cuts the reports screen from the pilot. " +
      "A doctor's financial report would today be scoped only by whatever WHERE clause its author " +
      "happened to write. It would be correct for a reason that is not ownership enforcement, and " +
      "so could stop being correct without anything failing. Scope it explicitly and test it.",
  },
};

/**
 * Every capability where at least one role holds `own`. **Derived from the matrix, never
 * hand-listed** — a second hand-maintained copy would drift from the first, which is the failure
 * this file exists to prevent rather than reproduce.
 *
 * Roles come from the Prisma enum rather than a literal, so adding a role cannot quietly narrow
 * what this sweeps.
 */
export function ownCapabilities(): Capability[] {
  const roles = Object.values(MembershipRole);
  return CAPABILITIES.filter((capability) =>
    roles.some((role) => permissionLevel(role, capability) === "own"),
  );
}
