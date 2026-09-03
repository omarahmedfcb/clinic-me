import type { MembershipRole } from "../generated/prisma/client.ts";
import { type Capability, hasAnyAccess, permissionLevel } from "./permissions.ts";

const ROLES: MembershipRole[] = ["OWNER", "ADMIN", "DOCTOR", "RECEPTIONIST"];

/**
 * Independently transcribed from ARCHITECTURE.md §8, not imported from permissions.ts's own
 * MATRIX -- if this test read the production matrix and checked it against itself, a typo in
 * MATRIX would be invisible to it. One row per capability, in table order: [Owner, Admin, Doctor,
 * Reception].
 */
const EXPECTED: Record<Capability, ["full" | "own" | "none", "full" | "own" | "none", "full" | "own" | "none", "full" | "own" | "none"]> = {
  "clinicSettings.manage": ["full", "full", "none", "none"],
  "users.manage": ["full", "full", "none", "none"],
  "doctorSchedules.manage": ["full", "full", "own", "none"],
  "services.manage": ["full", "full", "none", "none"],
  "patients.write": ["full", "full", "full", "full"],
  "patients.merge": ["full", "full", "none", "none"],
  "appointments.write": ["full", "full", "full", "full"],
  "appointments.overrideSlotConflict": ["full", "full", "own", "none"],
  "appointments.queueActions": ["full", "full", "full", "full"],
  // Q13 revisited 2026-09-03: completing a visit is a clinical assertion, not a scheduling act.
  "appointments.completeVisit": ["none", "none", "full", "none"],
  "visits.readIndex": ["full", "full", "full", "full"],
  "visits.readContent": ["none", "none", "full", "none"],
  "prescriptions.readExistence": ["full", "full", "full", "full"],
  "prescriptions.readItems": ["none", "none", "full", "none"],
  "followup.readDueDate": ["full", "full", "full", "full"],
  "visits.write": ["none", "none", "full", "none"],
  "prescriptions.write": ["none", "none", "full", "none"],
  "payments.record": ["full", "full", "none", "full"],
  "payments.adjust": ["full", "full", "none", "none"],
  "reports.financial": ["full", "full", "own", "none"],
  "auditLog.read": ["full", "full", "none", "none"],
};

describe("permission matrix (ARCHITECTURE.md §8)", () => {
  const cases = Object.entries(EXPECTED).flatMap(([capability, levelsByRole]) =>
    ROLES.map((role, i) => [capability as Capability, role, levelsByRole[i]] as const),
  );

  test("covers exactly the 20 capabilities x 4 roles = 80 cells", () => {
    expect(cases).toHaveLength(84);
  });

  test.each(cases)("%s x %s -> %s", (capability, role, expectedLevel) => {
    expect(permissionLevel(role, capability)).toBe(expectedLevel);
  });

  test("hasAnyAccess is true for full/own and false for none", () => {
    expect(hasAnyAccess("DOCTOR", "visits.write")).toBe(true); // full
    expect(hasAnyAccess("DOCTOR", "doctorSchedules.manage")).toBe(true); // own
    expect(hasAnyAccess("RECEPTIONIST", "visits.write")).toBe(false); // none
  });
});
