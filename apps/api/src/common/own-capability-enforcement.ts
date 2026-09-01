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
