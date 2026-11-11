// Release F4 (TEMPLATES-DESIGN §6): a completed visit's specialty section corrected under the visit's own amendment rule,
// reused rather than restated (mayCorrectRecord), with a reason; each correction keeps the values it replaced.
import { isDeepStrictEqual } from "node:util";
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import type { CopyField } from "../section-templates/section-fields.ts";
import { validateSectionValues } from "../section-templates/section-values.ts";
import { resolveAccess } from "./clinical.access.ts";
import { mayCorrectRecord } from "./visit-completion.ts";
import { listVisitSections, type SectionRefusal, type VisitSectionView } from "./visit-sections.ts";
import { visitScope } from "./visit-scope.ts";

export type AmendSectionRefusal = SectionRefusal | { code: "REASON_REQUIRED"; params: Record<string, never> } | { code: "NOT_COMPLETED"; params: Record<string, never> } | { code: "NOT_YOUR_VISIT"; params: Record<string, never> };

export async function amendVisitSection(
  caller: CallerContext,
  appointmentId: string,
  visitId: string,
  code: string,
  input: { values: Record<string, unknown>; reason: string },
  now: Date,
): Promise<{ ok: true; value: VisitSectionView } | { ok: false; refusal: AmendSectionRefusal }> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    const { access } = resolved;
    if (access.callerDoctorId === null) return { ok: false as const, refusal: { code: "NOT_A_DOCTOR" as const, params: {} } };
    const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { status: true, doctorId: true, completedAt: true } });
    if (visit === null) return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "visit" as const } } };
    if (visit.doctorId !== access.callerDoctorId) return { ok: false as const, refusal: { code: "NOT_YOUR_VISIT" as const, params: {} } };
    if (!(await mayCorrectRecord(tx, access, visit, now))) return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
    if (input.reason.trim() === "") return { ok: false as const, refusal: { code: "REASON_REQUIRED" as const, params: {} } };
    if (visit.status !== "COMPLETED") return { ok: false as const, refusal: { code: "NOT_COMPLETED" as const, params: {} } };

    const section = await tx.visitSpecialtySection.findFirst({ where: { visitId, code } });
    if (section === null) return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "visit" as const } } };
    const checked = validateSectionValues(section.fieldsAsUsed as unknown as CopyField[], input.values);
    if (!checked.ok) return { ok: false as const, refusal: { code: checked.code, params: { name: checked.name } } as SectionRefusal };

    await writeSectionCorrection(tx, visitId, section, checked.values, input.reason, caller.actor.userId);
    const [view] = (await listVisitSections(tx, visitId)).filter((row) => row.id === section.id);
    return { ok: true as const, value: view as VisitSectionView };
  });
}

/** One revision row with the values replaced, then the update; nothing when the checked values equal what is stored. */
export async function writeSectionCorrection(
  tx: TransactionClient,
  visitId: string,
  section: { id: string; fieldValues: unknown },
  values: Record<string, unknown>,
  reason: string,
  actorUserId: string,
): Promise<boolean> {
  if (isDeepStrictEqual(values, section.fieldValues)) return false;
  await tx.visitSpecialtySectionRevision.create({
    data: injected({ id: uuidv7(), sectionId: section.id, visitId, previousValues: section.fieldValues as never, reason, actorUserId }),
  });
  await tx.visitSpecialtySection.update({ where: { id: section.id }, data: { fieldValues: values as never, revision: { increment: 1 } } });
  return true;
}
