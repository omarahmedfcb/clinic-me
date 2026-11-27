// Release F3 (TEMPLATES-DESIGN §6): a visit's specialty sections, one per specialty on the visit doctor's profile. Opening
// snapshots the fields once and never again; values are checked against that snapshot; a read follows the procedures' rule.
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { withArabicLabels } from "../section-templates/field-labels-ar.ts";
import type { CopyField } from "../section-templates/section-fields.ts";
import { snapshotOf, validateSectionValues, type SectionValue } from "../section-templates/section-values.ts";
import { isPresentWithDoctor, resolveAccess, withinAmendmentGrace, type ClinicalRefusal } from "./clinical.access.ts";
import { prefilledValues } from "./visit-section-prefill.ts";
import { visitScope } from "./visit-scope.ts";

export type SectionRefusal =
  | ClinicalRefusal
  | { code: "NOT_A_DOCTOR"; params: RefusalParams }
  | { code: "ALREADY_COMPLETED"; params: RefusalParams }
  | { code: "UNKNOWN_SECTION_FIELD"; params: { name: string } }
  | { code: "SECTION_VALUE_INVALID"; params: { name: string } };
export type SectionResult<T> = { ok: true; value: T } | { ok: false; refusal: SectionRefusal };

export interface VisitSectionView {
  id: string;
  code: string;
  basedOnVersion: number;
  /** Ruled 2026-11-21: whether this section's template version shows the vitals section. */
  showVitals: boolean;
  /** The snapshot's visible fields, in the doctor's order. Hidden fields are not offered. */
  fields: (CopyField & { labelAr: string | null })[];
  values: Record<string, SectionValue>;
  revision: number;
  /** F4: each correction after completion, oldest first, with the values it replaced. */
  revisions: { id: string; previousValues: Record<string, SectionValue>; reason: string; actorUserId: string; createdAt: Date }[];
}

const notFound = { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "visit" as const } } };

export async function listVisitSections(tx: TransactionClient, visitId: string): Promise<VisitSectionView[]> {
  const rows = await tx.visitSpecialtySection.findMany({
    where: { visitId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      revisions: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, previousValues: true, reason: true, actorUserId: true, createdAt: true } },
      template: { select: { showVitals: true } },
    },
  });
  return rows.map((row) => ({
    revisions: row.revisions.map((revision) => ({ ...revision, previousValues: revision.previousValues as Record<string, SectionValue> })),
    id: row.id,
    code: row.code,
    basedOnVersion: row.basedOnVersion,
    showVitals: row.template.showVitals,
    fields: withArabicLabels((row.fieldsAsUsed as unknown as CopyField[]).filter((field) => !field.hidden)),
    values: row.fieldValues as Record<string, SectionValue>,
    revision: row.revision,
  }));
}

async function claimOwnDraft(tx: TransactionClient, caller: CallerContext, appointmentId: string, visitId: string, now: Date) {
  const resolved = await resolveAccess(tx, caller, appointmentId, now);
  if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal as SectionRefusal };
  const { access } = resolved;
  if (access.callerDoctorId === null) return { ok: false as const, refusal: { code: "NOT_A_DOCTOR" as const, params: {} } };
  if (!access.mayWriteClinical && !(await isPresentWithDoctor(tx, access.patientId, access.callerDoctorId))) {
    return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
  }
  const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { status: true, doctorId: true } });
  if (visit === null || visit.doctorId !== access.callerDoctorId) return notFound;
  if (visit.status === "COMPLETED") return { ok: false as const, refusal: { code: "ALREADY_COMPLETED" as const, params: {} } };
  return { ok: true as const, doctorId: visit.doctorId, patientId: access.patientId };
}

export async function getVisitSections(caller: CallerContext, appointmentId: string, visitId: string, now: Date): Promise<SectionResult<VisitSectionView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    const { access } = resolved;
    const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { id: true, doctorId: true, completedAt: true } });
    if (visit === null) return notFound;
    const mayRead =
      access.mayReadFullHistory ||
      withinAmendmentGrace(access.callerDoctorId, visit, now) ||
      (access.callerDoctorId !== null && (await isPresentWithDoctor(tx, access.patientId, access.callerDoctorId)));
    if (!mayRead) return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
    return { ok: true as const, value: await listVisitSections(tx, visitId) };
  });
}

/** Idempotent: a specialty that already has a section keeps its snapshot; only a specialty without one is snapshotted. */
export async function openVisitSections(caller: CallerContext, appointmentId: string, visitId: string, now: Date): Promise<SectionResult<VisitSectionView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimOwnDraft(tx, caller, appointmentId, visitId, now);
    if (!claimed.ok) return claimed;
    const specialties = await tx.doctorSpecialty.findMany({ where: { doctorId: claimed.doctorId }, orderBy: { position: "asc" } });
    const opened = new Set((await tx.visitSpecialtySection.findMany({ where: { visitId }, select: { code: true } })).map((row) => row.code));
    for (const { code } of specialties) {
      if (opened.has(code)) continue;
      const copy = await tx.doctorSectionTemplate.findFirst({ where: { doctorId: claimed.doctorId, code } });
      const latest = await tx.specialtyTemplate.findFirstOrThrow({ where: { code }, orderBy: { version: "desc" } });
      const snapshot = snapshotOf(copy, latest);
      const fieldValues = await prefilledValues(tx, caller, claimed.patientId, visitId, code, snapshot.fields);
      await tx.visitSpecialtySection.create({
        data: injected({ id: uuidv7(), visitId, doctorId: claimed.doctorId, code, basedOnVersion: snapshot.basedOnVersion, fieldsAsUsed: snapshot.fields as never, fieldValues: fieldValues as never }),
      });
    }
    return { ok: true as const, value: await listVisitSections(tx, visitId) };
  });
}

/** The whole set of values for one section, replacing the last, while the visit is the caller's own draft. */
export async function saveVisitSection(
  caller: CallerContext,
  appointmentId: string,
  visitId: string,
  code: string,
  values: Record<string, unknown>,
  now: Date,
): Promise<SectionResult<VisitSectionView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimOwnDraft(tx, caller, appointmentId, visitId, now);
    if (!claimed.ok) return claimed;
    const section = await tx.visitSpecialtySection.findFirst({ where: { visitId, code } });
    if (section === null) return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "visit" as const } } };
    const checked = validateSectionValues(section.fieldsAsUsed as unknown as CopyField[], values);
    if (!checked.ok) return { ok: false as const, refusal: { code: checked.code, params: { name: checked.name } } as SectionRefusal };
    await tx.visitSpecialtySection.update({ where: { id: section.id }, data: { fieldValues: checked.values as never } });
    const [view] = (await listVisitSections(tx, visitId)).filter((row) => row.id === section.id);
    return { ok: true as const, value: view as VisitSectionView };
  });
}
