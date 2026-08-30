import type { AppointmentStatus } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";

/**
 * Who may read what, and what gets recorded when they do — `PHASE-4.md`.
 *
 * ## Two levels, and why the gate is where it is
 *
 * **Level 1, the clinical summary**, is automatic. It is never behind a button, because a safety
 * signal behind a click is one a busy doctor does not see. Allergies are the case that decides
 * this: an allergy nobody looked at is worth nothing.
 *
 * **Level 2, the full record**, needs the patient to be *with* the doctor — ARRIVED, WAITING or
 * IN_CONSULTATION on that doctor's own queue. "Has an appointment" is too weak a gate because
 * reception creates bookings; a doctor could otherwise read any record by having someone book it.
 * "Is physically here and being seen" cannot be manufactured from a booking screen.
 *
 * ## Why this is not a permission-matrix change
 *
 * `visits.readContent` is FULL for DOCTOR and NONE for everyone else, which `PermissionGuard`
 * already enforces at the route. What it cannot decide is whether *this* doctor may read *this*
 * patient — that needs the appointment in hand. `permissions.ts` says so explicitly: telling `own`
 * apart from `full` against a specific resource "belongs to the service/controller once the
 * resource is loaded". This is that check, and it needs no new capability.
 */

/** The statuses that mean the patient is actually in front of the doctor. */
const PRESENT: readonly AppointmentStatus[] = ["ARRIVED", "WAITING", "IN_CONSULTATION"];

export type ClinicalRefusal =
  | { reason: "NOT_FOUND"; detail: string }
  | { reason: "NOT_PRESENT"; detail: string };

export interface AccessContext {
  appointmentId: string;
  patientId: string;
  doctorId: string;
  status: AppointmentStatus;
  /** The doctor row belonging to the caller, when the caller is a doctor at all. */
  callerDoctorId: string | null;
  /** True when this appointment belongs to someone other than the caller. */
  isAnotherDoctorsPatient: boolean;
  /** True when Level 2 may be served: the caller's own patient, and present. */
  mayReadFullHistory: boolean;
}

/** The doctor row for a user in this tenant, or null if they are not a doctor here. */
export async function doctorIdForUser(
  tx: TransactionClient,
  userId: string,
): Promise<string | null> {
  const doctor = await tx.doctor.findFirst({
    where: { membership: { userId } },
    select: { id: true },
  });
  return doctor?.id ?? null;
}

/**
 * Loads the appointment and works out what the caller may see.
 *
 * A cross-tenant id returns `NOT_FOUND`, never a refusal that admits the row exists — the tenant
 * extension has already made it indistinguishable from an id that never existed.
 */
export async function resolveAccess(
  tx: TransactionClient,
  caller: CallerContext,
  appointmentId: string,
): Promise<{ ok: true; access: AccessContext } | { ok: false; refusal: ClinicalRefusal }> {
  const appointment = await tx.appointment.findFirst({
    where: { id: appointmentId },
    select: { id: true, patientId: true, doctorId: true, status: true },
  });

  if (appointment === null) {
    return { ok: false, refusal: { reason: "NOT_FOUND", detail: "No such appointment." } };
  }

  const callerDoctorId = await doctorIdForUser(tx, caller.actor.userId);
  const isAnotherDoctorsPatient = callerDoctorId === null || callerDoctorId !== appointment.doctorId;

  return {
    ok: true,
    access: {
      appointmentId: appointment.id,
      patientId: appointment.patientId,
      doctorId: appointment.doctorId,
      status: appointment.status,
      callerDoctorId,
      isAnotherDoctorsPatient,
      mayReadFullHistory: !isAnotherDoctorsPatient && PRESENT.includes(appointment.status),
    },
  };
}

/**
 * Records a clinical read of **another doctor's** patient — the first real emitter of
 * `AuditAction.READ_SENSITIVE`, which has existed in the enum since Phase 1 with nothing writing it.
 *
 * Only cross-doctor reads are recorded, per the ruling. A doctor reading their own patient during
 * that patient's own visit is the ordinary act the system exists for; recording it would bury the
 * reads that matter under the ones that do not, and an audit trail nobody can read is not one.
 *
 * Written inside the caller's transaction, so a read that is rolled back leaves no claim that it
 * happened. `audit_logs` is append-only by trigger (D5), so this row can never be edited away.
 */
export async function recordSensitiveRead(
  tx: TransactionClient,
  caller: CallerContext,
  /** From the validated JWT. Passed in rather than added to CallerContext, which every service shares. */
  actorRole: string,
  access: AccessContext,
  level: "SUMMARY" | "FULL_HISTORY",
): Promise<void> {
  await tx.auditLog.create({
    data: injected({
      // No tenantId: the tenant-scoping extension injects it from the bound context, and supplying
      // it here would be a caller asserting its own tenant — which the extension refuses.
      actorUserId: caller.actor.userId,
      actorRole,
      action: "READ_SENSITIVE",
      entityType: "patients",
      entityId: access.patientId,
      // previousState is omitted rather than set: a read has no prior state, and Prisma writes
      // SQL NULL for an unset nullable Json column.
      // What was read, and about which appointment — enough to answer "who looked at this
      // patient, when, and under what pretext" without copying clinical content into the log.
      newState: {
        level,
        appointmentId: access.appointmentId,
        appointmentStatus: access.status,
        appointmentDoctorId: access.doctorId,
        callerDoctorId: access.callerDoctorId,
      },
      ipAddress: caller.actor.ip,
      userAgent: caller.actor.userAgent,
    }),
  });
}

export { PRESENT as PRESENT_STATUSES };
