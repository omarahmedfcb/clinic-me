// CHARTS-DESIGN §11 (R1): a patient's pregnancies and their antenatal rows, each save an append-only entry with a reason on re-save.
// Rows belong to the visit they were entered from (Q2); weight and blood pressure are read from that visit's vitals, never stored (Q15).
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import { recordAccess } from "../records/record-access.ts";
import { eddFromLmp, eddFromScan, gestationalAge, redatingAdvice, type GestationalAge, type RedatingAdvice } from "./pregnancy.ts";

type Code = "NOT_FOUND" | "CORRECTION_REASON_REQUIRED" | "INVALID_FIELD" | "PREGNANCY_ALREADY_OPEN" | "RECORD_NOT_YOUR_SPECIALTY"
  | "PREGNANCY_CLOSED" | "VISIT_NOT_IN_PROGRESS";
const denied = (caller: CallerContext) => withTenant(caller.tenantId, caller.actor, (tx) => recordAccess(tx, caller, "pregnancy"));
export type PregnancyResult<T> = { ok: true; value: T } | { ok: false; refusal: { code: Code; params: RefusalParams } };

export interface EpisodeState {
  lmp: string | null; edd: string; dating: "LMP" | "ULTRASOUND"; lmpEdd: string | null; scanDate: string | null; scanGestationalDays: number | null;
  gravida: number; para: number; abortions: number; closed: boolean; outcome: string | null; outcomeOn: string | null; deliveryMode: string | null;
  reason: string | null; recordedBy: string; recordedAt: string;
}
export interface AntenatalState {
  fundalHeightCm: number | null; fetalHeartBpm: number | null; fetalHeartNotHeard: boolean; fetalMovement: string | null;
  urineProtein: string | null; urineGlucose: string | null; oedema: string | null; notes: string | null; reason: string | null; recordedBy: string; recordedAt: string;
}
export interface AntenatalRow {
  visitId: string; appointmentId: string; date: string; draft: boolean; gestationalAge: GestationalAge;
  vitals: { weightKg: number | null; systolic: number | null; diastolic: number | null }; current: AntenatalState; trail: AntenatalState[];
}
export interface Episode { episodeId: string; current: EpisodeState; trail: EpisodeState[]; gestationalAgeToday: GestationalAge | null; advice: RedatingAdvice | null; rows: AntenatalRow[] }
export interface PregnancyRecord {
  patientId: string; sex: string | null; today: string; episodes: Episode[];
  currentVisit: { visitId: string; appointmentId: string; date: string } | null;
}

export interface EpisodeInput {
  episodeId?: string; lmp?: string | null; dating: "LMP" | "ULTRASOUND"; scanDate?: string | null; scanGestationalDays?: number | null;
  gravida: number; para: number; abortions: number; closed?: boolean; outcome?: string | null; outcomeOn?: string | null; deliveryMode?: string | null; reason?: string | null;
}
export interface AntenatalInput {
  episodeId: string; appointmentId?: string; visitId?: string; fundalHeightCm?: number | null; fetalHeartBpm?: number | null; fetalHeartNotHeard?: boolean;
  fetalMovement?: string | null; urineProtein?: string | null; urineGlucose?: string | null; oedema?: string | null; notes?: string | null; reason?: string | null;
}

const day = (value: Date | null) => (value === null ? null : value.toISOString().slice(0, 10));
const date = (value: string | null | undefined) => (value == null ? null : new Date(`${value}T00:00:00.000Z`));
const refuse = <T>(code: Code, params: RefusalParams = {}): PregnancyResult<T> => ({ ok: false, refusal: { code, params } });
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const BIRTHS = new Set(["LIVE_BIRTH", "STILLBIRTH"]);

async function patientOf(tx: TransactionClient, patientId: string) {
  return tx.patient.findFirst({ where: { id: patientId }, select: { id: true, gender: true } });
}

async function draftVisitOf(tx: TransactionClient, caller: CallerContext, patientId: string, appointmentId: string) {
  return tx.visit.findFirst({ where: { appointmentId, patientId, status: "DRAFT", ...visitScope(caller) }, select: { id: true, appointmentId: true } });
}

export async function getPregnancyRecord(caller: CallerContext, patientId: string, appointmentId: string | null, now: Date): Promise<PregnancyResult<PregnancyRecord>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const refused = await recordAccess(tx, caller, "pregnancy");
    if (refused !== null) return { ok: false as const, refusal: refused };
    const patient = await patientOf(tx, patientId);
    if (patient === null) return refuse("NOT_FOUND", { resource: "patient" });
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const today = todayInClinic(timezone, now);
    const recordedBy = { recordedByUser: { select: { fullName: true } } } as const;
    const episodeEntries = await tx.pregnancyEpisodeEntry.findMany({ where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: recordedBy });
    const rowEntries = await tx.antenatalEntry.findMany({ where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: recordedBy });
    const visitIds = [...new Set(rowEntries.map((entry) => entry.visitId))];
    const visits = await tx.visit.findMany({
      where: { id: { in: visitIds }, ...visitScope(caller) },
      select: { id: true, appointmentId: true, status: true, vitals: true, appointment: { select: { scheduledStart: true } } },
    });
    const visitById = new Map(visits.map((visit) => [visit.id, visit]));

    const byEpisode = new Map<string, EpisodeState[]>();
    for (const entry of episodeEntries) {
      byEpisode.set(entry.episodeId, [...(byEpisode.get(entry.episodeId) ?? []), {
        lmp: day(entry.lmp), edd: day(entry.edd)!, dating: entry.dating, lmpEdd: day(entry.lmpEdd), scanDate: day(entry.scanDate), scanGestationalDays: entry.scanGestationalDays,
        gravida: entry.gravida, para: entry.para, abortions: entry.abortions, closed: entry.closed, outcome: entry.outcome, outcomeOn: day(entry.outcomeOn),
        deliveryMode: entry.deliveryMode, reason: entry.reason, recordedBy: entry.recordedByUser.fullName, recordedAt: entry.createdAt.toISOString(),
      }]);
    }
    const byRow = new Map<string, { episodeId: string; visitId: string; trail: AntenatalState[] }>();
    for (const entry of rowEntries) {
      const key = `${entry.episodeId}:${entry.visitId}`;
      const found = byRow.get(key) ?? { episodeId: entry.episodeId, visitId: entry.visitId, trail: [] };
      found.trail.push({
        fundalHeightCm: entry.fundalHeightCm === null ? null : Number(entry.fundalHeightCm), fetalHeartBpm: entry.fetalHeartBpm, fetalHeartNotHeard: entry.fetalHeartNotHeard,
        fetalMovement: entry.fetalMovement, urineProtein: entry.urineProtein, urineGlucose: entry.urineGlucose, oedema: entry.oedema, notes: entry.notes,
        reason: entry.reason, recordedBy: entry.recordedByUser.fullName, recordedAt: entry.createdAt.toISOString(),
      });
      byRow.set(key, found);
    }

    const episodes: Episode[] = [...byEpisode].map(([episodeId, trail]) => {
      const current = trail[trail.length - 1]!;
      const rows = [...byRow.values()].filter((row) => row.episodeId === episodeId).flatMap((row): AntenatalRow[] => {
        const visit = visitById.get(row.visitId);
        if (visit === undefined) return [];
        const vitals = (typeof visit.vitals === "object" && visit.vitals !== null ? visit.vitals : {}) as Record<string, unknown>;
        const visitDate = todayInClinic(timezone, visit.appointment.scheduledStart);
        return [{
          visitId: visit.id, appointmentId: visit.appointmentId, date: visitDate, draft: visit.status === "DRAFT", gestationalAge: gestationalAge(current.edd, visitDate),
          vitals: { weightKg: num(vitals["weightKg"]), systolic: num(vitals["systolic"]), diastolic: num(vitals["diastolic"]) },
          current: row.trail[row.trail.length - 1]!, trail: row.trail,
        }];
      }).sort((a, b) => b.date.localeCompare(a.date) || b.visitId.localeCompare(a.visitId));
      const advice = current.dating === "ULTRASOUND" && current.lmpEdd !== null && current.scanGestationalDays !== null
        ? redatingAdvice(current.lmpEdd, current.edd, current.scanGestationalDays) : null;
      return { episodeId, current, trail, gestationalAgeToday: current.closed ? null : gestationalAge(current.edd, today), advice, rows };
    }).sort((a, b) => b.trail[0]!.recordedAt.localeCompare(a.trail[0]!.recordedAt));

    let currentVisit: PregnancyRecord["currentVisit"] = null;
    if (appointmentId !== null) {
      const draft = await tx.visit.findFirst({
        where: { appointmentId, patientId, status: "DRAFT", ...visitScope(caller) },
        select: { id: true, appointmentId: true, appointment: { select: { scheduledStart: true } } },
      });
      if (draft !== null) currentVisit = { visitId: draft.id, appointmentId: draft.appointmentId, date: todayInClinic(timezone, draft.appointment.scheduledStart) };
    }
    return { ok: true as const, value: { patientId, sex: patient.gender, today, episodes, currentVisit } };
  });
}

function episodeProblem(input: EpisodeInput): string | null {
  if (input.dating === "LMP" && input.lmp == null) return "lmp";
  if (input.dating === "ULTRASOUND" && (input.scanDate == null || input.scanGestationalDays == null)) return "scanDate";
  if (input.para + input.abortions >= input.gravida) return "gravida";
  if (input.closed === true && (input.outcome == null || input.outcomeOn == null)) return "outcome";
  if (input.deliveryMode != null && (input.closed !== true || !BIRTHS.has(input.outcome ?? ""))) return "deliveryMode";
  return null;
}

export async function saveEpisodeEntry(caller: CallerContext, patientId: string, input: EpisodeInput, now: Date): Promise<PregnancyResult<PregnancyRecord>> {
  const access = await denied(caller);
  if (access !== null) return { ok: false, refusal: access };
  const problem = episodeProblem(input);
  if (problem !== null) return refuse("INVALID_FIELD", { field: problem as never });
  const reason = input.reason?.trim() || null;
  const lmpEdd = input.lmp == null ? null : eddFromLmp(input.lmp);
  const edd = input.dating === "LMP" ? lmpEdd! : eddFromScan(input.scanDate!, input.scanGestationalDays!);
  const saved = await withTenant(caller.tenantId, caller.actor, async (tx): Promise<Code | "SAVED"> => {
    const patient = await patientOf(tx, patientId);
    if (patient === null) return "NOT_FOUND";
    const entries = await tx.pregnancyEpisodeEntry.findMany({ where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { episodeId: true, closed: true } });
    const latest = new Map(entries.map((entry) => [entry.episodeId, entry.closed]));
    let episodeId = input.episodeId;
    if (episodeId === undefined) {
      if ([...latest.values()].some((closed) => !closed)) return "PREGNANCY_ALREADY_OPEN";
      if (input.closed === true) return "INVALID_FIELD";
      episodeId = uuidv7();
    } else {
      if (!latest.has(episodeId)) return "NOT_FOUND";
      if (reason === null) return "CORRECTION_REASON_REQUIRED";
      if (input.closed !== true && [...latest].some(([id, closed]) => id !== episodeId && !closed)) return "PREGNANCY_ALREADY_OPEN";
    }
    await tx.pregnancyEpisodeEntry.create({
      data: injected({
        id: uuidv7(), patientId, episodeId, lmp: date(input.lmp), edd: date(edd)!, dating: input.dating, lmpEdd: input.dating === "ULTRASOUND" ? date(lmpEdd) : null,
        scanDate: input.dating === "ULTRASOUND" ? date(input.scanDate) : null, scanGestationalDays: input.dating === "ULTRASOUND" ? input.scanGestationalDays! : null,
        gravida: input.gravida, para: input.para, abortions: input.abortions, closed: input.closed === true,
        outcome: input.closed === true ? (input.outcome as never) : null, outcomeOn: input.closed === true ? date(input.outcomeOn) : null,
        deliveryMode: input.closed === true ? ((input.deliveryMode ?? null) as never) : null, reason: input.episodeId === undefined ? null : reason, recordedByUserId: caller.actor.userId,
      }),
    });
    return "SAVED";
  });
  if (saved === "NOT_FOUND") return refuse("NOT_FOUND", { resource: input.episodeId === undefined ? "patient" : "pregnancy" });
  if (saved === "INVALID_FIELD") return refuse("INVALID_FIELD", { field: "closed" });
  if (saved !== "SAVED") return refuse(saved);
  return getPregnancyRecord(caller, patientId, null, now);
}

export async function saveAntenatalEntry(caller: CallerContext, patientId: string, input: AntenatalInput, now: Date): Promise<PregnancyResult<PregnancyRecord>> {
  const access = await denied(caller);
  if (access !== null) return { ok: false, refusal: access };
  if (input.fetalHeartNotHeard === true && input.fetalHeartBpm != null) return refuse("INVALID_FIELD", { field: "fetalHeartBpm" });
  const reason = input.reason?.trim() || null;
  const saved = await withTenant(caller.tenantId, caller.actor, async (tx): Promise<Code | "SAVED"> => {
    if ((await patientOf(tx, patientId)) === null) return "NOT_FOUND";
    const episode = await tx.pregnancyEpisodeEntry.findFirst({ where: { patientId, episodeId: input.episodeId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { closed: true } });
    if (episode === null) return "NOT_FOUND";
    let visitId = input.visitId;
    if (visitId === undefined) {
      const draft = input.appointmentId === undefined ? null : await draftVisitOf(tx, caller, patientId, input.appointmentId);
      if (draft === null) return "VISIT_NOT_IN_PROGRESS";
      visitId = draft.id;
    }
    const existing = await tx.antenatalEntry.count({ where: { patientId, episodeId: input.episodeId, visitId } });
    if (existing === 0 && input.visitId !== undefined) return "NOT_FOUND";
    if (existing === 0 && episode.closed) return "PREGNANCY_CLOSED";
    if (existing > 0 && reason === null) return "CORRECTION_REASON_REQUIRED";
    await tx.antenatalEntry.create({
      data: injected({
        id: uuidv7(), patientId, episodeId: input.episodeId, visitId, fundalHeightCm: input.fundalHeightCm ?? null, fetalHeartBpm: input.fetalHeartBpm ?? null,
        fetalHeartNotHeard: input.fetalHeartNotHeard === true, fetalMovement: (input.fetalMovement ?? null) as never, urineProtein: (input.urineProtein ?? null) as never,
        urineGlucose: (input.urineGlucose ?? null) as never, oedema: (input.oedema ?? null) as never, notes: input.notes?.trim() || null,
        reason: existing > 0 ? reason : null, recordedByUserId: caller.actor.userId,
      }),
    });
    return "SAVED";
  });
  if (saved === "NOT_FOUND") return refuse("NOT_FOUND", { resource: "pregnancy" });
  if (saved !== "SAVED") return refuse(saved);
  return getPregnancyRecord(caller, patientId, input.appointmentId ?? null, now);
}
