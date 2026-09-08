// The patient-level clinical profile: family history and risk factors. PR 7b.
// Allergies are NOT here — `patient_allergies` is the one list, and two would drift.

import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { resolveAccess, type ClinicalRefusal } from "./clinical.access.ts";

export interface ClinicalProfile {
  patientId: string;
  familyHistory: string | null;
  riskFactors: string | null;
  updatedAt: Date | null;
}

export type ProfileResult<T> = { ok: true; value: T } | { ok: false; refusal: ClinicalRefusal };

/**
 * Read the profile for the patient on this appointment.
 *
 * Appointment-scoped like every other clinical read, so ownership comes from `resolveAccess` and
 * the transfer grant composes without being mentioned — the reversal Q18 already paid for.
 *
 * A patient with no profile row returns nulls rather than 404: nothing recorded is a legitimate
 * answer, and a 404 would make the screen show an error for an ordinary state.
 */
export async function getClinicalProfile(
  caller: CallerContext,
  appointmentId: string,
  now: Date,
): Promise<ProfileResult<ClinicalProfile>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    if (!resolved.access.mayReadFullHistory) {
      return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
    }

    const row = await tx.patientClinicalProfile.findUnique({
      where: { patientId: resolved.access.patientId },
      select: { familyHistory: true, riskFactors: true, updatedAt: true },
    });
    return {
      ok: true as const,
      value: {
        patientId: resolved.access.patientId,
        familyHistory: row?.familyHistory ?? null,
        riskFactors: row?.riskFactors ?? null,
        updatedAt: row?.updatedAt ?? null,
      },
    };
  });
}

export interface ProfilePatch {
  familyHistory?: string | null;
  riskFactors?: string | null;
}

/** Upsert, because "no profile yet" and "profile with empty fields" are the same thing to a doctor. */
export async function saveClinicalProfile(
  caller: CallerContext,
  appointmentId: string,
  patch: ProfilePatch,
  now: Date,
): Promise<ProfileResult<ClinicalProfile>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    if (!resolved.access.mayReadFullHistory) {
      return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
    }

    const patientId = resolved.access.patientId;
    const row = await tx.patientClinicalProfile.upsert({
      where: { patientId },
      create: injected({
        id: uuidv7(),
        patientId,
        familyHistory: patch.familyHistory ?? null,
        riskFactors: patch.riskFactors ?? null,
        updatedByUserId: caller.actor.userId,
      }),
      update: {
        ...(patch.familyHistory === undefined ? {} : { familyHistory: patch.familyHistory }),
        ...(patch.riskFactors === undefined ? {} : { riskFactors: patch.riskFactors }),
        updatedByUserId: caller.actor.userId,
      },
      select: { familyHistory: true, riskFactors: true, updatedAt: true },
    });

    return {
      ok: true as const,
      value: {
        patientId,
        familyHistory: row.familyHistory,
        riskFactors: row.riskFactors,
        updatedAt: row.updatedAt,
      },
    };
  });
}
