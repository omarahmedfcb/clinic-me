// CHARTS-DESIGN §4.6 (D2): a patient's dental treatment plan, written from the dentist's own open visit and read under the sections'
// rule. The price is copied from the service when planned; "done" adds the visit's procedure line at that copied price (Q6).
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import type { DentalPlanEventType, DentalPlanStatus } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { TEETH } from "../section-templates/chart-components.ts";
import type { CopyField } from "../section-templates/section-fields.ts";
import { isPresentWithDoctor, resolveAccess, withinAmendmentGrace, type ClinicalRefusal } from "./clinical.access.ts";
import { visitScope } from "./visit-scope.ts";

export type PlanRefusal =
  | ClinicalRefusal
  | { code: "NOT_A_DOCTOR" | "ALREADY_COMPLETED" | "NO_DENTAL_CHART" | "PLAN_ITEM_MOVED_ON" | "PLAN_ITEM_NOT_REVERSIBLE" | "REASON_REQUIRED"; params: RefusalParams }
  | { code: "TOOTH_NOT_IN_DENTITION"; params: { name: string } };
export type PlanResult<T> = { ok: true; value: T } | { ok: false; refusal: PlanRefusal };

export interface DentalPlanItemView {
  id: string;
  tooth: string;
  surfaces: string[];
  serviceId: string;
  serviceNameAr: string;
  serviceNameEn: string;
  priceMinor: number;
  currency: string;
  status: DentalPlanStatus;
  plannedVisitId: string;
  doneVisitId: string | null;
  createdAt: Date;
  events: { eventType: DentalPlanEventType; toStatus: DentalPlanStatus; priceMinorAfter: number; reason: string | null; visitId: string; createdAt: Date }[];
}

const refused = (code: Exclude<PlanRefusal["code"], "TOOTH_NOT_IN_DENTITION">, params: RefusalParams = {}) => ({ ok: false as const, refusal: { code, params } as PlanRefusal });
const notFound = (resource: "visit" | "service" | "dentalPlanItem") => refused("NOT_FOUND", { resource });

export async function listPlan(tx: TransactionClient, patientId: string): Promise<DentalPlanItemView[]> {
  const rows = await tx.dentalPlanItem.findMany({
    where: { patientId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      service: { select: { nameAr: true, nameEn: true } },
      events: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { eventType: true, toStatus: true, priceMinorAfter: true, reason: true, visitId: true, createdAt: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id, tooth: row.tooth, surfaces: row.surfaces, serviceId: row.serviceId, serviceNameAr: row.service.nameAr, serviceNameEn: row.service.nameEn,
    priceMinor: row.priceMinor, currency: row.currency, status: row.status, plannedVisitId: row.plannedVisitId, doneVisitId: row.doneVisitId,
    createdAt: row.createdAt, events: row.events,
  }));
}

async function claimOwnDraft(tx: TransactionClient, caller: CallerContext, appointmentId: string, visitId: string, now: Date) {
  const resolved = await resolveAccess(tx, caller, appointmentId, now);
  if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal as PlanRefusal };
  const { access } = resolved;
  if (access.callerDoctorId === null) return refused("NOT_A_DOCTOR");
  if (!access.mayWriteClinical && !(await isPresentWithDoctor(tx, access.patientId, access.callerDoctorId))) return refused("NOT_PRESENT");
  const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { status: true, doctorId: true } });
  if (visit === null || visit.doctorId !== access.callerDoctorId) return notFound("visit");
  if (visit.status === "COMPLETED") return refused("ALREADY_COMPLETED");
  return { ok: true as const, patientId: access.patientId };
}

async function dentitionOf(tx: TransactionClient, visitId: string): Promise<keyof typeof TEETH | null> {
  const section = await tx.visitSpecialtySection.findFirst({ where: { visitId, code: "DENTISTRY" }, select: { fieldsAsUsed: true, fieldValues: true } });
  const field = (section?.fieldsAsUsed as unknown as CopyField[] | undefined)?.find((f) => (f as { component?: string }).component === "odontogram");
  if (section === null || field === undefined) return null;
  const chart = (section.fieldValues as Record<string, { dentition?: keyof typeof TEETH } | undefined>)[field.key];
  return chart?.dentition ?? "PERMANENT";
}

export async function getDentalPlan(caller: CallerContext, appointmentId: string, visitId: string, now: Date): Promise<PlanResult<DentalPlanItemView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    const { access } = resolved;
    const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { id: true, doctorId: true, completedAt: true } });
    if (visit === null) return notFound("visit");
    const mayRead =
      access.mayReadFullHistory ||
      withinAmendmentGrace(access.callerDoctorId, visit, now) ||
      (access.callerDoctorId !== null && (await isPresentWithDoctor(tx, access.patientId, access.callerDoctorId)));
    if (!mayRead) return refused("NOT_PRESENT");
    return { ok: true as const, value: await listPlan(tx, access.patientId) };
  });
}

type PlanAction =
  | { kind: "plan"; tooth: string; surfaces: string[]; serviceId: string }
  | { kind: "done" | "revert" | "cancel"; itemId: string; reason?: string }
  | { kind: "reprice"; itemId: string; priceMinor: number; reason: string };

export async function changePlan(caller: CallerContext, appointmentId: string, visitId: string, action: PlanAction, now: Date): Promise<PlanResult<DentalPlanItemView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimOwnDraft(tx, caller, appointmentId, visitId, now);
    if (!claimed.ok) return claimed;
    const event = (itemId: string, eventType: DentalPlanEventType, from: DentalPlanStatus | null, to: DentalPlanStatus, before: number | null, after: number, reason: string | null) =>
      tx.dentalPlanItemEvent.create({ data: injected({ id: uuidv7(), itemId, visitId, eventType, fromStatus: from, toStatus: to, priceMinorBefore: before, priceMinorAfter: after, reason, actorUserId: caller.actor.userId }) });

    if (action.kind === "plan") {
      const dentition = await dentitionOf(tx, visitId);
      if (dentition === null) return refused("NO_DENTAL_CHART");
      if (!(TEETH[dentition] as readonly string[]).includes(action.tooth)) return { ok: false as const, refusal: { code: "TOOTH_NOT_IN_DENTITION" as const, params: { name: action.tooth } } };
      const service = await tx.service.findFirst({ where: { id: action.serviceId, isActive: true }, select: { priceMinor: true } });
      if (service === null) return notFound("service");
      const { currency } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { currency: true } });
      const id = uuidv7();
      await tx.dentalPlanItem.create({
        data: injected({ id, patientId: claimed.patientId, tooth: action.tooth, surfaces: action.surfaces, serviceId: action.serviceId, priceMinor: service.priceMinor, currency, plannedVisitId: visitId }),
      });
      await event(id, "PLANNED", null, "PLANNED", null, service.priceMinor, null);
      return { ok: true as const, value: await listPlan(tx, claimed.patientId) };
    }

    const item = await tx.dentalPlanItem.findFirst({ where: { id: action.itemId, patientId: claimed.patientId } });
    if (item === null) return notFound("dentalPlanItem");
    const reason = action.kind === "done" ? null : (action.reason ?? "");
    if (reason !== null && reason.trim() === "") return refused("REASON_REQUIRED");

    if (action.kind === "revert") {
      if (item.status !== "DONE" || item.doneVisitId !== visitId || item.doneProcedureId === null) return refused("PLAN_ITEM_NOT_REVERSIBLE");
      await tx.dentalPlanItem.update({ where: { id: item.id }, data: { status: "PLANNED", doneVisitId: null, doneProcedureId: null } });
      await tx.visitProcedure.delete({ where: { id: item.doneProcedureId } });
      await event(item.id, "REVERTED", "DONE", "PLANNED", null, item.priceMinor, reason);
      return { ok: true as const, value: await listPlan(tx, claimed.patientId) };
    }

    if (item.status !== "PLANNED") return refused("PLAN_ITEM_MOVED_ON", { status: item.status });
    if (action.kind === "done") {
      const line = await tx.visitProcedure.create({
        data: injected({ id: uuidv7(), visitId, serviceId: item.serviceId, quantity: 1, unitPriceMinor: item.priceMinor, source: "DOCTOR", recordedByUserId: caller.actor.userId }),
      });
      await tx.dentalPlanItem.update({ where: { id: item.id }, data: { status: "DONE", doneVisitId: visitId, doneProcedureId: line.id } });
      await event(item.id, "DONE", "PLANNED", "DONE", null, item.priceMinor, null);
    } else if (action.kind === "cancel") {
      await tx.dentalPlanItem.update({ where: { id: item.id }, data: { status: "CANCELLED" } });
      await event(item.id, "CANCELLED", "PLANNED", "CANCELLED", null, item.priceMinor, reason);
    } else if (action.kind === "reprice") {
      await tx.dentalPlanItem.update({ where: { id: item.id }, data: { priceMinor: action.priceMinor } });
      await event(item.id, "REPRICED", "PLANNED", "PLANNED", item.priceMinor, action.priceMinor, reason);
    }
    return { ok: true as const, value: await listPlan(tx, claimed.patientId) };
  });
}
