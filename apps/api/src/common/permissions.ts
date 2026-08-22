import type { MembershipRole } from "../generated/prisma/client.ts";

/**
 * ARCHITECTURE.md §8, transcribed as data -- "Permission matrix from ARCHITECTURE.md §8 as data,
 * not scattered conditionals" (PHASE-1.md). "own" (Doctor: schedules, slot-conflict override,
 * financial reports) means the role's access is restricted to resources tied to their own
 * membership. PermissionGuard only proves the role has *some* access to the capability -- telling
 * "own" apart from "full" against a *specific* resource (this doctor's own schedule vs. another
 * doctor's) needs the actual resource in hand, which a route-level guard checking a JWT claim
 * never has. That enforcement belongs to the service/controller once the resource is loaded.
 *
 * `permissionsOverride` (Membership.permissionsOverride, Json?) is intentionally not resolved
 * here -- ARCHITECTURE.md calls it "a per-membership override for edge cases" without specifying
 * a shape, and none of the required guard tests exercise it. Flagged, not silently implemented on
 * a guess: PermissionGuard currently checks the role's base matrix entry only.
 */
export const CAPABILITIES = [
  "clinicSettings.manage",
  "users.manage",
  "doctorSchedules.manage",
  "services.manage",
  "patients.write",
  "patients.merge",
  "appointments.write",
  "appointments.overrideSlotConflict",
  "appointments.queueActions",
  "visits.readIndex",
  "visits.readContent",
  "prescriptions.readExistence",
  "prescriptions.readItems",
  "followup.readDueDate",
  "visits.write",
  "prescriptions.write",
  "payments.record",
  "payments.adjust",
  "reports.financial",
  "auditLog.read",
] as const;

export type Capability = (typeof CAPABILITIES)[number];
export type PermissionLevel = "full" | "own" | "none";

const FULL: PermissionLevel = "full";
const OWN: PermissionLevel = "own";
const NONE: PermissionLevel = "none";

const MATRIX: Record<Capability, Record<MembershipRole, PermissionLevel>> = {
  "clinicSettings.manage": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: NONE },
  "users.manage": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: NONE },
  "doctorSchedules.manage": { OWNER: FULL, ADMIN: FULL, DOCTOR: OWN, RECEPTIONIST: NONE },
  "services.manage": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: NONE },
  "patients.write": { OWNER: FULL, ADMIN: FULL, DOCTOR: FULL, RECEPTIONIST: FULL },
  "patients.merge": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: NONE },
  "appointments.write": { OWNER: FULL, ADMIN: FULL, DOCTOR: FULL, RECEPTIONIST: FULL },
  "appointments.overrideSlotConflict": { OWNER: FULL, ADMIN: FULL, DOCTOR: OWN, RECEPTIONIST: NONE },
  "appointments.queueActions": { OWNER: FULL, ADMIN: FULL, DOCTOR: FULL, RECEPTIONIST: FULL },
  "visits.readIndex": { OWNER: FULL, ADMIN: FULL, DOCTOR: FULL, RECEPTIONIST: FULL },
  "visits.readContent": { OWNER: NONE, ADMIN: NONE, DOCTOR: FULL, RECEPTIONIST: NONE },
  "prescriptions.readExistence": { OWNER: FULL, ADMIN: FULL, DOCTOR: FULL, RECEPTIONIST: FULL },
  "prescriptions.readItems": { OWNER: NONE, ADMIN: NONE, DOCTOR: FULL, RECEPTIONIST: NONE },
  "followup.readDueDate": { OWNER: FULL, ADMIN: FULL, DOCTOR: FULL, RECEPTIONIST: FULL },
  "visits.write": { OWNER: NONE, ADMIN: NONE, DOCTOR: FULL, RECEPTIONIST: NONE },
  "prescriptions.write": { OWNER: NONE, ADMIN: NONE, DOCTOR: FULL, RECEPTIONIST: NONE },
  "payments.record": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: FULL },
  "payments.adjust": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: NONE },
  "reports.financial": { OWNER: FULL, ADMIN: FULL, DOCTOR: OWN, RECEPTIONIST: NONE },
  "auditLog.read": { OWNER: FULL, ADMIN: FULL, DOCTOR: NONE, RECEPTIONIST: NONE },
};

export function permissionLevel(role: MembershipRole, capability: Capability): PermissionLevel {
  return MATRIX[capability][role];
}

export function hasAnyAccess(role: MembershipRole, capability: Capability): boolean {
  return permissionLevel(role, capability) !== NONE;
}
