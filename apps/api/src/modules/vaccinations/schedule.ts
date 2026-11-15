// CHARTS-DESIGN §5.2–5.4 (V): the vaccination schedule is a data file, and this is the only code that reads it. Pure: due dates by calendar
// months from the birth date, the next dose of a series, and each row's current state from its latest entry. "today" is passed in.
import { EGYPT_SCHEDULE as scheduleFile } from "./egypt-schedule.ts";

export interface ScheduledDose { code: string; series: string; abbr: string; nameEn: string; nameAr: string; doseEn: string; doseAr: string; at: { days?: number; months?: number } }
export interface Schedule { header: { source: string; publication: string; version: string; citation: string }; compulsory: ScheduledDose[]; optional: ScheduledDose[] }
export interface EntryState {
  doseKey: string; kind: "COMPULSORY" | "OPTIONAL"; vaccineName: string; dueOn: string | null; given: boolean; givenOn: string | null;
  givenAt: "THIS_CLINIC" | "MOH_OFFICE" | "ELSEWHERE" | null; nextDoseOn: string | null; reason: string | null; recordedBy: string; recordedAt: string;
}
export interface RecordRow {
  doseKey: string; kind: "COMPULSORY" | "OPTIONAL"; dose: ScheduledDose | null; vaccineName: string; dueOn: string | null; suggestedNextDoseOn: string | null;
  overdue: boolean; current: EntryState | null; trail: EntryState[];
}

const text = (value: unknown) => typeof value === "string" && value.trim() !== "";
const validDose = (dose: ScheduledDose) => [dose.code, dose.series, dose.abbr, dose.nameEn, dose.nameAr, dose.doseEn, dose.doseAr].every(text)
  && (Number.isInteger(dose.at.days) || Number.isInteger(dose.at.months));

export function parseSchedule(file: unknown): Schedule {
  const schedule = file as Schedule;
  const header = schedule?.header;
  if (header === undefined || !text(header.source) || !text(header.publication) || !text(header.version) || !text(header.citation)) {
    throw new Error("vaccination schedule: the header must name its source, publication, version and citation");
  }
  const doses = [...(schedule.compulsory ?? []), ...(schedule.optional ?? [])];
  if (schedule.compulsory.length === 0 || !doses.every(validDose) || new Set(doses.map((d) => d.code)).size !== doses.length) {
    throw new Error("vaccination schedule: every dose needs a unique code, its names and an age in days or months");
  }
  return schedule;
}

export const SCHEDULE = parseSchedule(scheduleFile);

/** `isoDate` plus whole calendar months (clamped to the month's last day) or days. */
export function dueDate(birth: string, at: ScheduledDose["at"]): string {
  const [y, m, d] = birth.split("-").map(Number) as [number, number, number];
  if (at.months !== undefined) {
    const target = new Date(Date.UTC(y, m - 1 + at.months, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(d, lastDay));
    return target.toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(y, m - 1, d + (at.days ?? 0))).toISOString().slice(0, 10);
}

export function nextInSeries(schedule: Schedule, code: string): ScheduledDose | null {
  const list = [...schedule.compulsory, ...schedule.optional];
  const index = list.findIndex((dose) => dose.code === code);
  if (index < 0) return null;
  return list.slice(index + 1).find((dose) => dose.series === list[index]!.series) ?? null;
}

/** Every compulsory dose of the schedule, then every optional row the doctor added, with the latest entry deciding each row. */
export function recordRows(schedule: Schedule, birth: string, entries: EntryState[], today: string): RecordRow[] {
  const byKey = new Map<string, EntryState[]>();
  for (const entry of entries) byKey.set(entry.doseKey, [...(byKey.get(entry.doseKey) ?? []), entry]);
  const latest = (key: string) => byKey.get(key)?.at(-1) ?? null;
  const optionalByCode = new Map(schedule.optional.map((dose) => [dose.code, dose]));

  const compulsory = schedule.compulsory.map((dose): RecordRow => {
    const current = latest(dose.code);
    const dueOn = current?.dueOn ?? dueDate(birth, dose.at);
    const next = nextInSeries(schedule, dose.code);
    return {
      doseKey: dose.code, kind: "COMPULSORY", dose, vaccineName: dose.nameEn, dueOn,
      suggestedNextDoseOn: next === null ? null : dueDate(birth, next.at),
      overdue: current?.given !== true && dueOn < today, current, trail: byKey.get(dose.code) ?? [],
    };
  });
  const optional = [...byKey.keys()].filter((key) => key.startsWith("opt:")).map((key): RecordRow => {
    const current = latest(key) as EntryState;
    const dose = optionalByCode.get(key.split(":")[1] ?? "") ?? null;
    const next = dose === null ? null : nextInSeries(schedule, dose.code);
    return {
      doseKey: key, kind: "OPTIONAL", dose, vaccineName: current.vaccineName, dueOn: current.dueOn,
      suggestedNextDoseOn: next === null ? null : dueDate(birth, next.at), overdue: false, current, trail: byKey.get(key) ?? [],
    };
  });
  return [...compulsory, ...optional];
}
