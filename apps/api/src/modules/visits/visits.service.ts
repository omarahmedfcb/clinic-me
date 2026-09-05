import type { VisitStatus } from "../../generated/prisma/enums.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { attachmentsForVisit, type AttachmentView } from "../attachments/attachments.service.ts";
import {
  doctorIdForUser,
  isPresentWithDoctor,
  recordSensitiveRead,
  type AccessContext,
} from "../clinical/clinical.access.ts";
import { hasActiveTransferGrant } from "../transfers/transfer-access.ts";

/**
 * One past visit, opened on its own. `PHASE-4.md` Q18.
 *
 * ## Why this route had to exist
 *
 * Every clinical read in the system was keyed by *appointment* —
 * `GET /appointments/:id/clinical-summary` and `/clinical-history` — so a visit had no address of
 * its own. That was not an oversight: it fell out of the queue being the only way anyone reached
 * clinical content, and it held until a doctor needed to look backwards rather than at the patient
 * in front of them. `ClinicalSection` could show that a visit happened and one line of it, and
 * offered nowhere to click, because there was nowhere to click *to*.
 *
 * ## The access rule, and why presence cannot be it
 *
 * The founder's ruling: **a doctor may open a visit they authored, unconditionally; a colleague's
 * visit follows the existing Level 2 rule and its transfer grant.**
 *
 * `clinical.access.ts` gates Level 2 on `own patient && PRESENT`. A doctor opening a visit from
 * *history* is by definition not looking at a present patient, so `PRESENT` as the rule here would
 * refuse exactly the case the route was built for. The honest reading is that presence was always a
 * proxy for *"this patient is your business right now"*, and for a past visit the better question
 * is **"was this your visit"** — which the `doctor_id` on the row answers directly, and which
 * nobody can manufacture from a booking screen.
 *
 * That keeps the cross-doctor boundary exactly where D24 put it: a colleague's visit still needs
 * presence or a live transfer grant, and reading one still writes a `READ_SENSITIVE` audit row.
 *
 * ## Doctor-only, and refused at the guard
 *
 * `visits.readContent` is `FULL` for `DOCTOR` and `NONE` for everyone else, so a reception token
 * never reaches this service. `visits-detail.integration.spec.ts` pairs that with a 403-at-the-guard
 * test, which is what `PHASE-4.md` Q13 requires of any route returning clinical content.
 */

export type VisitDetailRefusalReason = "NOT_FOUND" | "NOT_A_DOCTOR" | "NOT_PERMITTED";

export type VisitDetailResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: VisitDetailRefusalReason; detail: string };

export interface VisitDetail {
  id: string;
  patientId: string;
  doctorId: string;
  appointmentId: string;
  status: VisitStatus;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;

  complaint: string | null;
  medicalHistory: string | null;
  examination: string | null;
  diagnosis: string | null;
  treatmentPlan: string | null;
  doctorNotes: string | null;
  followUpDate: Date | null;
  followUpIntervalDays: number | null;

  /** Filed against this visit. Metadata only — the bytes need their own gated request. */
  attachments: AttachmentView[];

  /**
   * Whether the caller wrote this visit.
   *
   * Sent so the screen can say whose record it is looking at rather than leaving the doctor to
   * infer it. It is a **display fact, not an authorisation one** — the decision it reflects was
   * already made below, and a client cannot change the outcome by editing it.
   */
  authoredByCaller: boolean;
}

/**
 * The visit, or a refusal.
 *
 * `now` is passed in, never read here: the transfer window is compared against it, and a boundary
 * that reads its own clock cannot be tested at the boundary (CLAUDE.md).
 */
export async function getVisitDetail(
  caller: CallerContext,
  visitId: string,
  now: Date,
): Promise<VisitDetailResult<VisitDetail>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctorId = await doctorIdForUser(tx, caller.actor.userId);
    if (doctorId === null) {
      return {
        ok: false as const,
        reason: "NOT_A_DOCTOR" as const,
        detail: "Only a doctor may open a visit.",
      };
    }

    // Tenant-scoped by the extension, so another tenant's visit is indistinguishable from one that
    // never existed -- 404, never 403 (CLAUDE.md; Q18 says so for this route in particular).
    const visit = await tx.visit.findFirst({
      where: { id: visitId },
      select: {
        id: true,
        patientId: true,
        doctorId: true,
        appointmentId: true,
        status: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
        complaint: true,
        medicalHistory: true,
        examination: true,
        diagnosis: true,
        treatmentPlan: true,
        doctorNotes: true,
        followUpDate: true,
        followUpIntervalDays: true,
      },
    });
    if (visit === null) {
      return { ok: false as const, reason: "NOT_FOUND" as const, detail: "No such visit." };
    }

    const authoredByCaller = visit.doctorId === doctorId;

    // The appointment's status is needed for the colleague's-visit branch and for the audit row.
    // Loaded once, whichever branch is taken, so the recorded context is the same either way.
    const appointment = await tx.appointment.findFirst({
      where: { id: visit.appointmentId },
      select: { status: true },
    });

    let via: AccessContext["fullHistoryVia"] = null;
    if (authoredByCaller) {
      // Unconditional. Presence is the wrong question about a record you wrote yourself.
      via = "PRESENT";
    } else {
      // **Presence is asked of the patient and the caller, never of this visit's appointment.**
      // That appointment is a month old and `COMPLETED` by definition -- reading presence off it
      // would refuse a colleague who has the patient in their room right now, which is the bug the
      // first draft of this file had and a test caught.
      if (await isPresentWithDoctor(tx, visit.patientId, doctorId)) {
        via = "PRESENT";
      } else if (await hasActiveTransferGrant(tx, { patientId: visit.patientId, doctorId }, now)) {
        via = "TRANSFER_GRANT";
      } else {
        // 403 rather than 404: the caller is a doctor in this tenant. The tenant boundary is the
        // one that must stay indistinguishable, and the query above already enforced it.
        return {
          ok: false as const,
          reason: "NOT_PERMITTED" as const,
          detail: "This visit belongs to another doctor's patient, who is not currently in your care.",
        };
      }
    }

    const attachments = await attachmentsForVisit(tx, visit.id);

    // Cross-doctor reads only, per the ruling in `clinical.access.ts`: recording a doctor reading
    // their own record would bury the reads that matter under the ones that do not.
    if (!authoredByCaller) {
      await recordSensitiveRead(
        tx,
        caller,
        caller.role,
        {
          appointmentId: visit.appointmentId,
          patientId: visit.patientId,
          doctorId: visit.doctorId,
          status: appointment?.status ?? "COMPLETED",
          callerDoctorId: doctorId,
          isAnotherDoctorsPatient: true,
          mayReadFullHistory: true,
          fullHistoryVia: via,
        },
        "FULL_HISTORY",
      );
    }

    return { ok: true as const, value: { ...visit, attachments, authoredByCaller } };
  });
}
