// F4's correction screen (ruled 2026-11-10): the doctor's own completed visit, under the visit's amendment rule, corrected
// in one save with one reason: the visit's text and its specialty sections, one revision row per record that really changed.
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import type { CopyField } from "../section-templates/section-fields.ts";
import { validateSectionValues } from "../section-templates/section-values.ts";
import { resolveAccess } from "./clinical.access.ts";
import { AMENDABLE, mayCorrectRecord, writeVisitTextCorrection, type AmendableField } from "./visit-completion.ts";
import { writeSectionCorrection } from "./visit-section-amend.ts";
import { visitScope } from "./visit-scope.ts";

export type CorrectionClosed = "NOT_A_DOCTOR" | "NOT_YOUR_VISIT" | "NOT_COMPLETED" | "OUTSIDE_RULE";
export type CorrectionRefusal = { code: string; params: RefusalParams };

class Refused extends Error {
  constructor(readonly refusal: CorrectionRefusal) {
    super(refusal.code);
  }
}

async function writeVitalsCorrection(tx: TransactionClient, visitId: string, before: unknown, vitals: Record<string, number>, reason: string, actorUserId: string): Promise<number | null> {
  const previous = (typeof before === "object" && before !== null ? before : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(previous), ...Object.keys(vitals)])].sort();
  if (keys.every((key) => previous[key] === vitals[key])) return null;
  await tx.visitRevision.create({
    data: injected({ id: uuidv7(), visitId, changedFields: ["vitals"], previousValues: { vitals: before ?? null }, actorUserId, reason }),
  });
  return (await tx.visit.update({ where: { id: visitId }, data: { vitals, revision: { increment: 1 } }, select: { revision: true } })).revision;
}

const CLOSED_CODE: Record<CorrectionClosed, string> = { NOT_A_DOCTOR: "NOT_A_DOCTOR", NOT_YOUR_VISIT: "NOT_YOUR_VISIT", NOT_COMPLETED: "NOT_COMPLETED", OUTSIDE_RULE: "NOT_PRESENT" };

async function openFor(tx: TransactionClient, caller: CallerContext, appointmentId: string, visitId: string, now: Date) {
  const resolved = await resolveAccess(tx, caller, appointmentId, now);
  if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal as CorrectionRefusal };
  const { access } = resolved;
  const visit = await tx.visit.findFirst({
    where: { id: visitId, appointmentId, ...visitScope(caller) },
    select: { status: true, doctorId: true, completedAt: true, revision: true, vitals: true, complaint: true, medicalHistory: true, examination: true, diagnosis: true, treatmentPlan: true, doctorNotes: true },
  });
  if (visit === null) return { ok: false as const, refusal: { code: "NOT_FOUND", params: { resource: "visit" as const } } };
  const closed: CorrectionClosed | null =
    access.callerDoctorId === null ? "NOT_A_DOCTOR"
      : visit.doctorId !== access.callerDoctorId ? "NOT_YOUR_VISIT"
        : visit.status !== "COMPLETED" ? "NOT_COMPLETED"
          : !(await mayCorrectRecord(tx, access, visit, now)) ? "OUTSIDE_RULE"
            : null;
  return { ok: true as const, visit, closed };
}

export async function correctionStatus(caller: CallerContext, appointmentId: string, visitId: string, now: Date): Promise<{ ok: true; value: { allowed: boolean; closed: CorrectionClosed | null } } | { ok: false; refusal: CorrectionRefusal }> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const opened = await openFor(tx, caller, appointmentId, visitId, now);
    if (!opened.ok) return opened;
    return { ok: true as const, value: { allowed: opened.closed === null, closed: opened.closed } };
  });
}

export async function correctVisit(
  caller: CallerContext,
  appointmentId: string,
  visitId: string,
  input: { reason: string; changes: Partial<Record<AmendableField, string>>; sections: Record<string, Record<string, unknown>>; vitals?: Record<string, number> },
  now: Date,
): Promise<{ ok: true; value: { visitRevisions: number; sectionRevisions: number } } | { ok: false; refusal: CorrectionRefusal }> {
  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      const opened = await openFor(tx, caller, appointmentId, visitId, now);
      if (!opened.ok) return opened;
      if (opened.closed !== null) return { ok: false as const, refusal: { code: CLOSED_CODE[opened.closed], params: {} } };
      if (input.reason.trim() === "") return { ok: false as const, refusal: { code: "REASON_REQUIRED", params: {} } };

      const before = opened.visit.revision;
      const textChanges = Object.fromEntries(Object.entries(input.changes).filter(([field]) => (AMENDABLE as readonly string[]).includes(field)));
      let after = await writeVisitTextCorrection(tx, visitId, opened.visit, { reason: input.reason, changes: textChanges }, caller.actor.userId);
      if (input.vitals !== undefined) after = await writeVitalsCorrection(tx, visitId, opened.visit.vitals, input.vitals, input.reason, caller.actor.userId) ?? after;

      let sectionRevisions = 0;
      for (const [code, values] of Object.entries(input.sections)) {
        const section = await tx.visitSpecialtySection.findFirst({ where: { visitId, code } });
        if (section === null) throw new Refused({ code: "NOT_FOUND", params: { resource: "visit" } });
        const checked = validateSectionValues(section.fieldsAsUsed as unknown as CopyField[], values);
        if (!checked.ok) throw new Refused({ code: checked.code, params: { name: checked.name } });
        if (await writeSectionCorrection(tx, visitId, section, checked.values, input.reason, caller.actor.userId)) sectionRevisions += 1;
      }
      return { ok: true as const, value: { visitRevisions: after - before, sectionRevisions } };
    });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, refusal: error.refusal };
    throw error;
  }
}
