// CHARTS-DESIGN §6 (T): a patient's trends, read through an appointment by exactly the past visit's gate (visit-detail.ts), with
// its cross-doctor audit row. Completed visits only: a draft's numbers are not yet a fact to plot.
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { isPresentWithDoctor, recordSensitiveRead, resolveAccess, type ClinicalRefusal } from "./clinical.access.ts";
import { buildTrendSeries, type TrendField, type TrendRecordKey, type TrendSeries, type TrendVisit } from "./trend-series.ts";
import { visitScope } from "./visit-scope.ts";
import { bmi } from "../nutrition/bmi.ts";
import { pta, type Audiogram } from "../ent/hearing.ts";

type Result<T> = { ok: true; value: T } | { ok: false; refusal: ClinicalRefusal };
type RecordPoint = NonNullable<TrendVisit["records"]>[number];
const point = (kind: string, key: TrendRecordKey, unit: string, value: number): RecordPoint => ({ kind, key, unit, value });

export async function getAppointmentTrends(
  caller: CallerContext,
  actorRole: string,
  appointmentId: string,
  now: Date,
): Promise<Result<{ series: TrendSeries[] }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    const access = resolved.access;

    const currentlyMine =
      !access.isAnotherDoctorsPatient &&
      access.callerDoctorId !== null &&
      (await isPresentWithDoctor(tx, access.patientId, access.callerDoctorId));
    if (!access.mayReadFullHistory && !currentlyMine) {
      return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
    }

    const visits = await tx.visit.findMany({
      where: { patientId: access.patientId, status: "COMPLETED", ...visitScope(caller) },
      select: { id: true, appointmentId: true, completedAt: true, createdAt: true, vitals: true },
    });
    const sections = await tx.visitSpecialtySection.findMany({
      where: { visitId: { in: visits.map((visit) => visit.id) } },
      select: { visitId: true, code: true, fieldsAsUsed: true, fieldValues: true },
    });

    const antenatal = await tx.antenatalEntry.findMany({
      where: { visitId: { in: visits.map((visit) => visit.id) } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { visitId: true, episodeId: true, fundalHeightCm: true, fetalHeartBpm: true },
    });
    const latestRow = new Map(antenatal.map((row) => [`${row.visitId}:${row.episodeId}`, row]));
    const eyes = await tx.eyeExamEntry.findMany({
      where: { visitId: { in: visits.map((visit) => visit.id) } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { visitId: true, rightIop: true, leftIop: true },
    });
    const latestEye = new Map(eyes.map((row) => [row.visitId, row]));
    const nutrition = await tx.nutritionEntry.findMany({
      where: { visitId: { in: visits.map((visit) => visit.id) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { visitId: true, waistCm: true, bodyFatPct: true },
    });
    const latestNutrition = new Map(nutrition.map((row) => [row.visitId, row]));
    const hearing = await tx.hearingEntry.findMany({
      where: { visitId: { in: visits.map((visit) => visit.id) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { visitId: true, audiogram: true },
    });
    const latestHearing = new Map(hearing.map((row) => [row.visitId, row.audiogram as unknown as Audiogram]));
    const hearingOf = (visitId: string): RecordPoint[] => {
      const audiogram = latestHearing.get(visitId);
      if (audiogram === undefined) return [];
      return ([["ptaRight", pta(audiogram.right).value], ["ptaLeft", pta(audiogram.left).value]] as const)
        .flatMap(([key, value]) => (value === null ? [] : [point("hearing", key, "dB HL", value)]));
    };
    const nutritionOf = (visit: { id: string; vitals: unknown }): RecordPoint[] => {
      const row = latestNutrition.get(visit.id);
      if (row === undefined) return [];
      const vitals = (typeof visit.vitals === "object" && visit.vitals !== null ? visit.vitals : {}) as Record<string, unknown>;
      const value = bmi(typeof vitals["weightKg"] === "number" ? vitals["weightKg"] : null, typeof vitals["heightCm"] === "number" ? vitals["heightCm"] : null);
      return [
        ...(row.waistCm === null ? [] : [point("nutrition", "waistCm", "cm", Number(row.waistCm))]),
        ...(row.bodyFatPct === null ? [] : [point("nutrition", "bodyFatPct", "%", Number(row.bodyFatPct))]),
        ...(value === null ? [] : [point("nutrition", "bmi", "kg/m²", value)]),
      ];
    };
    const recordsOf = (visitId: string): RecordPoint[] => [...[...latestRow.values()].filter((row) => row.visitId === visitId).flatMap((row) => [
      ...(row.fundalHeightCm === null ? [] : [point("obstetric", "fundalHeightCm", "cm", Number(row.fundalHeightCm))]),
      ...(row.fetalHeartBpm === null ? [] : [point("obstetric", "fetalHeartBpm", "bpm", row.fetalHeartBpm)]),
    ]), ...(([["iopRight", latestEye.get(visitId)?.rightIop], ["iopLeft", latestEye.get(visitId)?.leftIop]] as const)
      .flatMap(([key, value]) => (value == null ? [] : [point("eye", key, "mmHg", Number(value))])))];

    if (access.isAnotherDoctorsPatient) await recordSensitiveRead(tx, caller, actorRole, access, "FULL_HISTORY");

    const series = buildTrendSeries(visits.map((visit) => ({
      visitId: visit.id,
      appointmentId: visit.appointmentId,
      at: (visit.completedAt ?? visit.createdAt).toISOString(),
      vitals: visit.vitals,
      records: [...recordsOf(visit.id), ...nutritionOf(visit), ...hearingOf(visit.id)],
      sections: sections.filter((section) => section.visitId === visit.id).map((section) => ({
        code: section.code,
        fields: section.fieldsAsUsed as unknown as TrendField[],
        values: section.fieldValues as Record<string, unknown>,
      })),
    })));
    return { ok: true as const, value: { series } };
  });
}
