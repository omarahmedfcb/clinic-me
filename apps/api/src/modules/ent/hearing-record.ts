// CHARTS-DESIGN §14 (R4): a patient's audiograms, one row per visit, each save an append-only entry with a reason on re-save, PTA per ear
// computed and never typed. A new row comes only from the caller's visit in progress; reading and writing are the ENT doctor's (§11.0).
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import { recordAccess } from "../records/record-access.ts";
import { audiogramProblems, pta, type Audiogram } from "./hearing.ts";

type Code = "NOT_FOUND" | "CORRECTION_REASON_REQUIRED" | "FIELD_OUT_OF_RANGE" | "VISIT_NOT_IN_PROGRESS" | "RECORD_NOT_YOUR_SPECIALTY";
export type HearingResult<T> = { ok: true; value: T } | { ok: false; refusal: { code: Code; params: RefusalParams } };

type Pta = { value: number; missing: [] } | { value: null; missing: number[] };
export interface HearingState { audiogram: Audiogram; ptaRight: Pta; ptaLeft: Pta; reason: string | null; recordedBy: string; recordedAt: string }
export interface HearingRow { visitId: string; appointmentId: string; date: string; draft: boolean; current: HearingState; trail: HearingState[] }
export interface HearingRecord { patientId: string; rows: HearingRow[]; currentVisit: { visitId: string; appointmentId: string; date: string } | null }
export interface HearingInput { appointmentId?: string; visitId?: string; audiogram: unknown; reason?: string | null }

const refuse = <T>(code: Code, params: RefusalParams = {}): HearingResult<T> => ({ ok: false, refusal: { code, params } });
export const stateOf = (audiogram: Audiogram) => ({ audiogram, ptaRight: pta(audiogram.right), ptaLeft: pta(audiogram.left) });

export async function getHearingRecord(caller: CallerContext, patientId: string, appointmentId: string | null, _now: Date): Promise<HearingResult<HearingRecord>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "hearing");
    if (access !== null) return { ok: false as const, refusal: access };
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const entries = await tx.hearingEntry.findMany({ where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { recordedByUser: { select: { fullName: true } } } });
    const visits = await tx.visit.findMany({
      where: { id: { in: [...new Set(entries.map((entry) => entry.visitId))] }, ...visitScope(caller) },
      select: { id: true, appointmentId: true, status: true, appointment: { select: { scheduledStart: true } } },
    });
    const byVisit = new Map<string, HearingState[]>();
    for (const entry of entries) {
      byVisit.set(entry.visitId, [...(byVisit.get(entry.visitId) ?? []), {
        ...stateOf(entry.audiogram as unknown as Audiogram), reason: entry.reason, recordedBy: entry.recordedByUser.fullName, recordedAt: entry.createdAt.toISOString(),
      }]);
    }
    const rows = visits.flatMap((visit): HearingRow[] => {
      const trail = byVisit.get(visit.id);
      return trail === undefined ? [] : [{
        visitId: visit.id, appointmentId: visit.appointmentId, date: todayInClinic(timezone, visit.appointment.scheduledStart), draft: visit.status === "DRAFT",
        current: trail[trail.length - 1]!, trail,
      }];
    }).sort((a, b) => b.date.localeCompare(a.date) || b.visitId.localeCompare(a.visitId));
    let currentVisit: HearingRecord["currentVisit"] = null;
    if (appointmentId !== null) {
      const draft = await tx.visit.findFirst({
        where: { appointmentId, patientId, status: "DRAFT", ...visitScope(caller) }, select: { id: true, appointmentId: true, appointment: { select: { scheduledStart: true } } },
      });
      if (draft !== null) currentVisit = { visitId: draft.id, appointmentId: draft.appointmentId, date: todayInClinic(timezone, draft.appointment.scheduledStart) };
    }
    return { ok: true as const, value: { patientId, rows, currentVisit } };
  });
}

export async function saveHearingEntry(caller: CallerContext, patientId: string, input: HearingInput, now: Date): Promise<HearingResult<HearingRecord>> {
  const access = await withTenant(caller.tenantId, caller.actor, (tx) => recordAccess(tx, caller, "hearing"));
  if (access !== null) return { ok: false, refusal: access };
  const checked = audiogramProblems(input.audiogram);
  if (checked.audiogram === null) return refuse("FIELD_OUT_OF_RANGE", { fields: checked.fields });
  const reason = input.reason?.trim() || null;
  const saved = await withTenant(caller.tenantId, caller.actor, async (tx): Promise<Code | "SAVED"> => {
    if ((await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } })) === null) return "NOT_FOUND";
    let visitId = input.visitId;
    if (visitId === undefined) {
      const draft = input.appointmentId === undefined ? null
        : await tx.visit.findFirst({ where: { appointmentId: input.appointmentId, patientId, status: "DRAFT", ...visitScope(caller) }, select: { id: true } });
      if (draft === null) return "VISIT_NOT_IN_PROGRESS";
      visitId = draft.id;
    }
    const existing = await tx.hearingEntry.count({ where: { patientId, visitId } });
    if (existing === 0 && input.visitId !== undefined) return "NOT_FOUND";
    if (existing > 0 && reason === null) return "CORRECTION_REASON_REQUIRED";
    await tx.hearingEntry.create({
      data: injected({ id: uuidv7(), patientId, visitId, audiogram: JSON.parse(JSON.stringify(checked.audiogram)), reason: existing > 0 ? reason : null, recordedByUserId: caller.actor.userId }),
    });
    return "SAVED";
  });
  if (saved === "NOT_FOUND") return refuse("NOT_FOUND", { resource: "visit" });
  if (saved !== "SAVED") return refuse(saved);
  return getHearingRecord(caller, patientId, input.appointmentId ?? null, now);
}
