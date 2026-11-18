// CHARTS-DESIGN §5 (V): a child's vaccination record. Read by every staff role, written by doctors; each save is a new entry, so the
// trail is the table. Due dates come from the schedule file at read time, so a new schedule version reaches every recorded child.
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { recordAccess, type RecordRefusal } from "../records/record-access.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { recordRows, SCHEDULE, type EntryState, type RecordRow, type Schedule, type ScheduledDose } from "./schedule.ts";
import { scheduleVaccineReminder } from "./vaccine-reminders.ts";

export type VaccinationRefusal =
  | { code: "NOT_FOUND"; params: { resource: "patient" } }
  | { code: RefusedCode; params: RefusalParams }
  | RecordRefusal;
type RefusedCode = "UNKNOWN_VACCINE_DOSE" | "VACCINE_NAME_REQUIRED" | "GIVEN_DATE_REQUIRED" | "CORRECTION_REASON_REQUIRED";
export type VaccinationResult<T> = { ok: true; value: T } | { ok: false; refusal: VaccinationRefusal };

export interface VaccinationRecord {
  patientId: string;
  dateOfBirth: string | null;
  schedule: Schedule["header"];
  optionalVaccines: ScheduledDose[];
  rows: RecordRow[];
  overdueCount: number;
}

export interface EntryInput {
  doseKey: string;
  vaccineName?: string;
  dueOn?: string | null;
  given: boolean;
  givenOn?: string | null;
  givenAt?: "THIS_CLINIC" | "MOH_OFFICE" | "ELSEWHERE" | null;
  nextDoseOn?: string | null;
  reason?: string | null;
}

const day = (value: Date | null) => (value === null ? null : value.toISOString().slice(0, 10));
const date = (value: string | null | undefined) => (value === null || value === undefined ? null : new Date(`${value}T00:00:00.000Z`));
const notFound = { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "patient" as const } } };
const refused = (code: RefusedCode) => ({ ok: false as const, refusal: { code, params: {} } });

export async function getVaccinationRecord(caller: CallerContext, patientId: string, now: Date): Promise<VaccinationResult<VaccinationRecord>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "vaccinations");
    if (access !== null) return { ok: false as const, refusal: access };
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true, dateOfBirth: true } });
    if (patient === null) return notFound;
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const entries = await tx.vaccinationEntry.findMany({
      where: { patientId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { recordedByUser: { select: { fullName: true } } },
    });
    const states: EntryState[] = entries.map((entry) => ({
      doseKey: entry.doseKey, kind: entry.kind, vaccineName: entry.vaccineName, dueOn: day(entry.dueOn), given: entry.given, givenOn: day(entry.givenOn),
      givenAt: entry.givenAt, nextDoseOn: day(entry.nextDoseOn), reason: entry.reason, recordedBy: entry.recordedByUser.fullName, recordedAt: entry.createdAt.toISOString(),
    }));
    const dateOfBirth = day(patient.dateOfBirth);
    const rows = dateOfBirth === null ? [] : recordRows(SCHEDULE, dateOfBirth, states, todayInClinic(timezone, now));
    return {
      ok: true as const,
      value: { patientId, dateOfBirth, schedule: SCHEDULE.header, optionalVaccines: SCHEDULE.optional, rows, overdueCount: rows.filter((row) => row.overdue).length },
    };
  });
}

export async function saveVaccinationEntry(caller: CallerContext, patientId: string, input: EntryInput, now: Date): Promise<VaccinationResult<VaccinationRecord>> {
  const access = await withTenant(caller.tenantId, caller.actor, (tx) => recordAccess(tx, caller, "vaccinations"));
  if (access !== null) return { ok: false, refusal: access };
  const compulsory = SCHEDULE.compulsory.find((dose) => dose.code === input.doseKey);
  const optionalCode = input.doseKey.startsWith("opt:") ? input.doseKey.split(":")[1] : undefined;
  const catalogued = SCHEDULE.optional.find((dose) => dose.code === optionalCode);
  if (compulsory === undefined && catalogued === undefined && !/^opt:other:[0-9a-f-]{36}$/.test(input.doseKey)) return refused("UNKNOWN_VACCINE_DOSE");
  const vaccineName = compulsory?.nameEn ?? (catalogued === undefined ? input.vaccineName?.trim() : `${catalogued.nameEn}, ${catalogued.doseEn}`);
  if (vaccineName === undefined || vaccineName === "") return refused("VACCINE_NAME_REQUIRED");
  if (input.given && (input.givenOn == null)) return refused("GIVEN_DATE_REQUIRED");
  const reason = input.reason?.trim() || null;

  const saved = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } });
    if (patient === null) return "NOT_FOUND" as const;
    const correcting = (await tx.vaccinationEntry.count({ where: { patientId, doseKey: input.doseKey } })) > 0;
    if (correcting && reason === null) return "CORRECTION_REASON_REQUIRED" as const;
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    await tx.vaccinationEntry.create({
      data: injected({
        id: uuidv7(), patientId, doseKey: input.doseKey, scheduleVersion: SCHEDULE.header.version, kind: compulsory === undefined ? "OPTIONAL" : "COMPULSORY",
        vaccineName, dueOn: date(input.dueOn), given: input.given, givenOn: input.given ? date(input.givenOn) : null,
        givenAt: input.given ? (input.givenAt ?? "THIS_CLINIC") : null, nextDoseOn: date(input.nextDoseOn), reason: correcting ? reason : null, recordedByUserId: caller.actor.userId,
      }),
    });
    await scheduleVaccineReminder(tx, { patientId, doseKey: input.doseKey, nextDoseOn: input.nextDoseOn ?? null, timeZone: timezone });
    return "SAVED" as const;
  });
  if (saved === "NOT_FOUND") return notFound;
  if (saved === "CORRECTION_REASON_REQUIRED") return refused(saved);
  return getVaccinationRecord(caller, patientId, now);
}
