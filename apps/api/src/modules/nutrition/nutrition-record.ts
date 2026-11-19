// CHARTS-DESIGN §13 (R3): a patient's nutrition rows, one per visit, each save an append-only entry with a reason on re-save; BMI from that
// visit's own weight and height, never typed. A new row comes only from the caller's visit in progress; the plan's foods are resolved here.
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import { recordAccess } from "../records/record-access.ts";
import { bmi, bmiCategory, type BmiCategory } from "./bmi.ts";
import type { DietPlan } from "./diet-totals.ts";
import { resolvePlan } from "./food-lines.ts";
import { planProblems } from "./plan-input.ts";

type Code = "NOT_FOUND" | "CORRECTION_REASON_REQUIRED" | "FIELD_OUT_OF_RANGE" | "VISIT_NOT_IN_PROGRESS" | "RECORD_NOT_YOUR_SPECIALTY";
export type NutritionResult<T> = { ok: true; value: T } | { ok: false; refusal: { code: Code; params: RefusalParams } };

export interface NutritionState { waistCm: number | null; bodyFatPct: number | null; targetWeightKg: number | null; plan: DietPlan; reason: string | null; recordedBy: string; recordedAt: string }
export interface NutritionRow {
  visitId: string; appointmentId: string; date: string; draft: boolean; weightKg: number | null; heightCm: number | null;
  bmi: number | null; bmiCategory: BmiCategory | null; current: NutritionState; trail: NutritionState[];
}
export interface NutritionRecord {
  patientId: string; ageYears: number | null; rows: NutritionRow[];
  currentVisit: { visitId: string; appointmentId: string; date: string; weightKg: number | null; heightCm: number | null } | null;
}
export interface NutritionInput { appointmentId?: string; visitId?: string; waistCm: number | null; bodyFatPct: number | null; targetWeightKg: number | null; plan: unknown; reason?: string | null }

const RANGES = { waistCm: [40, 250], bodyFatPct: [3, 75], targetWeightKg: [20, 300] } as const;
const refuse = <T>(code: Code, params: RefusalParams = {}): NutritionResult<T> => ({ ok: false, refusal: { code, params } });
const n = (value: { toString(): string } | null) => (value === null ? null : Number(value));
const vital = (vitals: unknown, key: string): number | null => {
  const value = typeof vitals === "object" && vitals !== null ? (vitals as Record<string, unknown>)[key] : null;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};
export const ageOn = (dob: Date | null, day: string): number | null => {
  if (dob === null) return null;
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const birth = dob.toISOString().slice(0, 10).split("-").map(Number) as [number, number, number];
  return y - birth[0] - (m < birth[1] || (m === birth[1] && d < birth[2]) ? 1 : 0);
};

export async function getNutritionRecord(caller: CallerContext, patientId: string, appointmentId: string | null, now: Date): Promise<NutritionResult<NutritionRecord>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "nutrition");
    if (access !== null) return { ok: false as const, refusal: access };
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { dateOfBirth: true } });
    if (patient === null) return refuse<NutritionRecord>("NOT_FOUND", { resource: "patient" });
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const entries = await tx.nutritionEntry.findMany({ where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { recordedByUser: { select: { fullName: true } } } });
    const visits = await tx.visit.findMany({
      where: { id: { in: [...new Set(entries.map((entry) => entry.visitId))] }, ...visitScope(caller) },
      select: { id: true, appointmentId: true, status: true, vitals: true, appointment: { select: { scheduledStart: true } } },
    });
    const byVisit = new Map<string, NutritionState[]>();
    for (const entry of entries) {
      byVisit.set(entry.visitId, [...(byVisit.get(entry.visitId) ?? []), {
        waistCm: n(entry.waistCm), bodyFatPct: n(entry.bodyFatPct), targetWeightKg: n(entry.targetWeightKg), plan: entry.plan as unknown as DietPlan,
        reason: entry.reason, recordedBy: entry.recordedByUser.fullName, recordedAt: entry.createdAt.toISOString(),
      }]);
    }
    const rows = visits.flatMap((visit): NutritionRow[] => {
      const trail = byVisit.get(visit.id);
      if (trail === undefined) return [];
      const date = todayInClinic(timezone, visit.appointment.scheduledStart);
      const weightKg = vital(visit.vitals, "weightKg");
      const heightCm = vital(visit.vitals, "heightCm");
      const value = bmi(weightKg, heightCm);
      return [{ visitId: visit.id, appointmentId: visit.appointmentId, date, draft: visit.status === "DRAFT", weightKg, heightCm, bmi: value,
        bmiCategory: bmiCategory(value, ageOn(patient.dateOfBirth, date)), current: trail[trail.length - 1]!, trail }];
    }).sort((a, b) => b.date.localeCompare(a.date) || b.visitId.localeCompare(a.visitId));

    let currentVisit: NutritionRecord["currentVisit"] = null;
    if (appointmentId !== null) {
      const draft = await tx.visit.findFirst({
        where: { appointmentId, patientId, status: "DRAFT", ...visitScope(caller) }, select: { id: true, appointmentId: true, vitals: true, appointment: { select: { scheduledStart: true } } },
      });
      if (draft !== null) currentVisit = { visitId: draft.id, appointmentId: draft.appointmentId, date: todayInClinic(timezone, draft.appointment.scheduledStart), weightKg: vital(draft.vitals, "weightKg"), heightCm: vital(draft.vitals, "heightCm") };
    }
    return { ok: true as const, value: { patientId, ageYears: ageOn(patient.dateOfBirth, todayInClinic(timezone, now)), rows, currentVisit } };
  });
}

export async function saveNutritionEntry(caller: CallerContext, patientId: string, input: NutritionInput, now: Date): Promise<NutritionResult<NutritionRecord>> {
  const access = await withTenant(caller.tenantId, caller.actor, (tx) => recordAccess(tx, caller, "nutrition"));
  if (access !== null) return { ok: false, refusal: access };
  const checked = planProblems(input.plan);
  const fields = [...(Object.keys(RANGES) as Array<keyof typeof RANGES>).filter((key) => {
    const value = input[key];
    return value !== null && (value < RANGES[key][0] || value > RANGES[key][1] || Math.abs(Math.round(value * 10) - value * 10) > 1e-9);
  }), ...checked.fields];
  if (fields.length > 0 || checked.plan === null) return refuse("FIELD_OUT_OF_RANGE", { fields });
  const reason = input.reason?.trim() || null;
  const saved = await withTenant(caller.tenantId, caller.actor, async (tx): Promise<Code | "SAVED" | { fields: string[] }> => {
    if ((await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } })) === null) return "NOT_FOUND";
    let visitId = input.visitId;
    if (visitId === undefined) {
      const draft = input.appointmentId === undefined ? null
        : await tx.visit.findFirst({ where: { appointmentId: input.appointmentId, patientId, status: "DRAFT", ...visitScope(caller) }, select: { id: true } });
      if (draft === null) return "VISIT_NOT_IN_PROGRESS";
      visitId = draft.id;
    }
    const existing = await tx.nutritionEntry.count({ where: { patientId, visitId } });
    if (existing === 0 && input.visitId !== undefined) return "NOT_FOUND";
    if (existing > 0 && reason === null) return "CORRECTION_REASON_REQUIRED";
    const resolved = await resolvePlan(tx, checked.plan!);
    if ("missing" in resolved) return { fields: resolved.missing };
    await tx.nutritionEntry.create({
      data: injected({
        id: uuidv7(), patientId, visitId, waistCm: input.waistCm, bodyFatPct: input.bodyFatPct, targetWeightKg: input.targetWeightKg,
        plan: JSON.parse(JSON.stringify(resolved.plan)), reason: existing > 0 ? reason : null, recordedByUserId: caller.actor.userId,
      }),
    });
    return "SAVED";
  });
  if (saved === "NOT_FOUND") return refuse("NOT_FOUND", { resource: "visit" });
  if (typeof saved === "object") return refuse("FIELD_OUT_OF_RANGE", { fields: saved.fields });
  if (saved !== "SAVED") return refuse(saved);
  return getNutritionRecord(caller, patientId, input.appointmentId ?? null, now);
}
