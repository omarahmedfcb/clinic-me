// Release F2 (TEMPLATES-DESIGN §5): a doctor reads and edits only their own copies. Another doctor's copy, or a
// specialty the doctor does not have, is absent rather than refused, so its existence is never confirmed.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext, type TransactionClient } from "../../prisma/with-tenant.ts";
import { doctorIdForMembership } from "../clinical/clinical.access.ts";
import { withArabicLabels } from "./field-labels-ar.ts";
import { adoptCopy, applyEdit, copyOfDefaults, type CopyField, type FieldDefinition, type FieldEdit } from "./section-fields.ts";

export interface SectionCaller {
  tenantId: string;
  membershipId: string;
  actor: ActorContext;
}

export interface SectionTemplateView {
  code: string;
  position: number;
  latestVersion: number;
  /** Ruled 2026-11-21: whether the latest version, and the copy's version, show the vitals section. */
  latestShowVitals: boolean;
  copy: { id: string; basedOnVersion: number; fields: CopyField[]; showVitals: boolean } | null;
  defaults: FieldDefinition[];
  removalNotes: Record<string, { en: string; ar: string }>;
}

type Absent = { ok: false; code: "NOT_FOUND" };
export type CopyOutcome =
  | { ok: true; copy: { id: string; code: string; basedOnVersion: number; fields: CopyField[] } }
  | Absent
  | { ok: false; code: "DEFAULT_FIELD_FIXED"; name: string }
  | { ok: false; code: "INVALID_FIELD" };

async function latestTemplate(tx: TransactionClient, code: string) {
  return tx.specialtyTemplate.findFirstOrThrow({ where: { code }, orderBy: { version: "desc" } });
}

export async function listOwnSectionTemplates(caller: SectionCaller): Promise<SectionTemplateView[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctorId = await doctorIdForMembership(tx, caller.membershipId);
    if (doctorId === null) return [];
    const specialties = await tx.doctorSpecialty.findMany({ where: { doctorId }, orderBy: { position: "asc" } });
    const copies = await tx.doctorSectionTemplate.findMany({ where: { doctorId }, include: { template: { select: { showVitals: true } } } });
    const views: SectionTemplateView[] = [];
    for (const specialty of specialties) {
      const latest = await latestTemplate(tx, specialty.code);
      const copy = copies.find((row) => row.code === specialty.code);
      views.push({
        code: specialty.code,
        position: specialty.position,
        latestVersion: latest.version,
        latestShowVitals: latest.showVitals,
        defaults: withArabicLabels(latest.fields as unknown as FieldDefinition[]),
        removalNotes: latest.removalNotes as unknown as SectionTemplateView["removalNotes"],
        copy: copy === undefined ? null
          : { id: copy.id, basedOnVersion: copy.basedOnVersion, fields: withArabicLabels(copy.fields as unknown as CopyField[]), showVitals: copy.template.showVitals },
      });
    }
    return views;
  });
}

/** First use: the copy starts as the current default version. A second call returns the copy already made. */
export async function createOwnSectionTemplate(caller: SectionCaller, code: string): Promise<CopyOutcome> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctorId = await doctorIdForMembership(tx, caller.membershipId);
    if (doctorId === null) return { ok: false, code: "NOT_FOUND" };
    const specialty = await tx.doctorSpecialty.findFirst({ where: { doctorId, code } });
    if (specialty === null) return { ok: false, code: "NOT_FOUND" };
    const existing = await tx.doctorSectionTemplate.findFirst({ where: { doctorId, code } });
    if (existing !== null) {
      return { ok: true, copy: { id: existing.id, code, basedOnVersion: existing.basedOnVersion, fields: existing.fields as unknown as CopyField[] } };
    }
    const latest = await latestTemplate(tx, code);
    const fields = copyOfDefaults(latest.fields as unknown as FieldDefinition[]);
    const row = await tx.doctorSectionTemplate.create({
      data: injected({ id: uuidv7(), doctorId, code, basedOnVersion: latest.version, fields: fields as never }),
    });
    return { ok: true, copy: { id: row.id, code, basedOnVersion: row.basedOnVersion, fields } };
  });
}

export async function updateOwnSectionTemplate(caller: SectionCaller, id: string, edits: FieldEdit[]): Promise<CopyOutcome> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctorId = await doctorIdForMembership(tx, caller.membershipId);
    if (doctorId === null) return { ok: false, code: "NOT_FOUND" };
    const copy = await tx.doctorSectionTemplate.findFirst({ where: { id, doctorId }, include: { template: true } });
    if (copy === null) return { ok: false, code: "NOT_FOUND" };
    const outcome = applyEdit(copy.template.fields as unknown as FieldDefinition[], edits, () => `own_${uuidv7().replace(/-/g, "").slice(-12)}`);
    if (!outcome.ok) return outcome;
    await tx.doctorSectionTemplate.update({ where: { id }, data: { fields: outcome.fields as never } });
    return { ok: true, copy: { id, code: copy.code, basedOnVersion: copy.basedOnVersion, fields: outcome.fields } };
  });
}

export async function adoptLatestSectionTemplate(caller: SectionCaller, id: string): Promise<CopyOutcome> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctorId = await doctorIdForMembership(tx, caller.membershipId);
    if (doctorId === null) return { ok: false, code: "NOT_FOUND" };
    const copy = await tx.doctorSectionTemplate.findFirst({ where: { id, doctorId } });
    if (copy === null) return { ok: false, code: "NOT_FOUND" };
    const latest = await latestTemplate(tx, copy.code);
    const current = copy.fields as unknown as CopyField[];
    if (copy.basedOnVersion >= latest.version) return { ok: true, copy: { id, code: copy.code, basedOnVersion: copy.basedOnVersion, fields: current } };
    const fields = adoptCopy(current, latest.fields as unknown as FieldDefinition[]);
    await tx.doctorSectionTemplate.update({ where: { id }, data: { basedOnVersion: latest.version, fields: fields as never } });
    return { ok: true, copy: { id, code: copy.code, basedOnVersion: latest.version, fields } };
  });
}
