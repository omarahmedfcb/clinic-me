// CHARTS-DESIGN §12 (R2): a patient's eye examinations, one row per visit, each save an append-only entry with a reason on re-save. A new
// row comes only from the caller's visit in progress (Q2); the prescription's rules are eye-exam.ts's, and the database's CHECKs.
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import { recordAccess } from "../records/record-access.ts";
import { eyeProblems, pdProblems } from "./eye-exam.ts";

type Code = "NOT_FOUND" | "CORRECTION_REASON_REQUIRED" | "FIELD_OUT_OF_RANGE" | "VISIT_NOT_IN_PROGRESS" | "RECORD_NOT_YOUR_SPECIALTY";
export type EyeResult<T> = { ok: true; value: T } | { ok: false; refusal: { code: Code; params: RefusalParams } };

export interface EyeSide {
  vaUnaided: string | null; vaCorrected: string | null; vaPinhole: string | null; iop: number | null;
  sphere: number | null; cylinder: number | null; axis: number | null; add: number | null;
}
/** `od` the right eye, `os` the left, as an optician writes them; PD is binocular, once for both eyes. */
export interface EyeState { od: EyeSide; os: EyeSide; pd: number | null; nearPd: number | null; reason: string | null; recordedBy: string; recordedAt: string }
export interface EyeRow { visitId: string; appointmentId: string; date: string; draft: boolean; current: EyeState; trail: EyeState[] }
export interface EyeRecord { patientId: string; rows: EyeRow[]; currentVisit: { visitId: string; appointmentId: string; date: string } | null }
export interface EyeInput { appointmentId?: string; visitId?: string; od: EyeSide; os: EyeSide; pd: number | null; nearPd: number | null; reason?: string | null }

const refuse = <T>(code: Code, params: RefusalParams = {}): EyeResult<T> => ({ ok: false, refusal: { code, params } });
const n = (value: { toString(): string } | null) => (value === null ? null : Number(value));
type Row = Record<string, unknown> & { recordedByUser: { fullName: string }; createdAt: Date; reason: string | null };
const side = (row: Row, eye: "right" | "left"): EyeSide => {
  const get = (key: string) => row[`${eye}${key}`] as never;
  return {
    vaUnaided: get("VaUnaided"), vaCorrected: get("VaCorrected"), vaPinhole: get("VaPinhole"), iop: n(get("Iop")),
    sphere: n(get("Sphere")), cylinder: n(get("Cylinder")), axis: get("Axis"), add: n(get("Add")),
  };
};
const columns = (r: EyeSide, l: EyeSide, pd: number | null, nearPd: number | null) => ({
  rightVaUnaided: r.vaUnaided, leftVaUnaided: l.vaUnaided, rightVaCorrected: r.vaCorrected, leftVaCorrected: l.vaCorrected,
  rightVaPinhole: r.vaPinhole, leftVaPinhole: l.vaPinhole, rightIop: r.iop, leftIop: l.iop, rightSphere: r.sphere, leftSphere: l.sphere,
  rightCylinder: r.cylinder, leftCylinder: l.cylinder, rightAxis: r.axis, leftAxis: l.axis, rightAdd: r.add, leftAdd: l.add, pdMm: pd, nearPdMm: nearPd,
});

export async function getEyeRecord(caller: CallerContext, patientId: string, appointmentId: string | null, now: Date): Promise<EyeResult<EyeRecord>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "eyes");
    if (access !== null) return { ok: false as const, refusal: access };
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const entries = await tx.eyeExamEntry.findMany({
      where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { recordedByUser: { select: { fullName: true } } },
    });
    const visits = await tx.visit.findMany({
      where: { id: { in: [...new Set(entries.map((entry) => entry.visitId))] }, ...visitScope(caller) },
      select: { id: true, appointmentId: true, status: true, appointment: { select: { scheduledStart: true } } },
    });
    const byVisit = new Map<string, EyeState[]>();
    for (const entry of entries as unknown as Array<Row & { visitId: string }>) {
      const state: EyeState = { od: side(entry, "right"), os: side(entry, "left"), pd: n(entry["pdMm"] as never), nearPd: n(entry["nearPdMm"] as never), reason: entry.reason, recordedBy: entry.recordedByUser.fullName, recordedAt: entry.createdAt.toISOString() };
      byVisit.set(entry.visitId, [...(byVisit.get(entry.visitId) ?? []), state]);
    }
    const rows = visits.flatMap((visit): EyeRow[] => {
      const trail = byVisit.get(visit.id);
      return trail === undefined ? [] : [{
        visitId: visit.id, appointmentId: visit.appointmentId, date: todayInClinic(timezone, visit.appointment.scheduledStart), draft: visit.status === "DRAFT",
        current: trail[trail.length - 1]!, trail,
      }];
    }).sort((a, b) => b.date.localeCompare(a.date) || b.visitId.localeCompare(a.visitId));

    let currentVisit: EyeRecord["currentVisit"] = null;
    if (appointmentId !== null) {
      const draft = await tx.visit.findFirst({
        where: { appointmentId, patientId, status: "DRAFT", ...visitScope(caller) }, select: { id: true, appointmentId: true, appointment: { select: { scheduledStart: true } } },
      });
      if (draft !== null) currentVisit = { visitId: draft.id, appointmentId: draft.appointmentId, date: todayInClinic(timezone, draft.appointment.scheduledStart) };
    }
    return { ok: true as const, value: { patientId, rows, currentVisit } };
  });
}

export async function saveEyeEntry(caller: CallerContext, patientId: string, input: EyeInput, now: Date): Promise<EyeResult<EyeRecord>> {
  const access = await withTenant(caller.tenantId, caller.actor, (tx) => recordAccess(tx, caller, "eyes"));
  if (access !== null) return { ok: false, refusal: access };
  const fields = [...eyeProblems(input.od).map((field) => `od.${field}`), ...eyeProblems(input.os).map((field) => `os.${field}`), ...pdProblems(input.pd, input.nearPd)];
  if (fields.length > 0) return refuse("FIELD_OUT_OF_RANGE", { fields });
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
    const existing = await tx.eyeExamEntry.count({ where: { patientId, visitId } });
    if (existing === 0 && input.visitId !== undefined) return "NOT_FOUND";
    if (existing > 0 && reason === null) return "CORRECTION_REASON_REQUIRED";
    await tx.eyeExamEntry.create({
      data: injected({
        id: uuidv7(), patientId, visitId, ...columns(input.od, input.os, input.pd, input.nearPd), reason: existing > 0 ? reason : null, recordedByUserId: caller.actor.userId,
      }),
    });
    return "SAVED";
  });
  if (saved === "NOT_FOUND") return refuse("NOT_FOUND", { resource: "visit" });
  if (saved !== "SAVED") return refuse(saved);
  return getEyeRecord(caller, patientId, input.appointmentId ?? null, now);
}
