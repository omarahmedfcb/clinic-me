// The doctor's working week as a human enters it (SCHEDULE-DESIGN, 2026-11-26): hours with fixed breaks, rest days, and exceptional rows
// (a weekday's own hours, or an extra break on it), built into the one-row-per-weekday set the schema stores and read back from it.
import type { ScheduleTemplate } from "./schedules-api.ts";

export interface Window { startTime: string; endTime: string }
export interface WorkingHoursPattern {
  startTime: string;
  endTime: string;
  validFrom: string;
  validTo: string | null;
  /** JS `getDay()` values that are NOT worked. */
  daysOff: number[];
  breaks: Window[];
}
export interface ExceptionalRow { id: string; weekday: number; kind: "hours" | "break"; startTime: string; endTime: string }

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
const windowKey = (w: Window) => `${w.startTime}-${w.endTime}`;
const byStart = (a: Window, b: Window) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime);
const breaksKey = (breaks: Window[]) => [...breaks].sort(byStart).map(windowKey).join(",");
let nextId = 0;
export const newRowId = (): string => `row-${(nextId += 1)}`;

/** The pattern the stored rows imply: the hours and the set of breaks most working days share; ties fall to the earliest weekday. */
export function inferPattern(templates: ScheduleTemplate[], today: string): WorkingHoursPattern {
  if (templates.length === 0) return { startTime: "09:00", endTime: "17:00", validFrom: today, validTo: null, daysOff: [5, 6], breaks: [] };
  const worked = new Set(templates.map((template) => template.weekday));
  const sorted = [...templates].sort((a, b) => a.weekday - b.weekday);
  const [startTime, endTime] = majority(sorted.map((t) => `${t.startTime}|${t.endTime}`)).split("|") as [string, string];
  const breakSet = majority(sorted.map((t) => breaksKey(t.breaks)));
  const earliest = templates.reduce((a, b) => (a.validFrom <= b.validFrom ? a : b));
  return {
    startTime, endTime, validFrom: earliest.validFrom, validTo: earliest.validTo,
    daysOff: ALL_WEEKDAYS.filter((day) => !worked.has(day)),
    breaks: breakSet === "" ? [] : breakSet.split(",").map((key) => { const [s, e] = key.split("-") as [string, string]; return { startTime: s, endTime: e }; }),
  };
}

function majority(keys: string[]): string {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** What the stored rows say beyond the pattern: a working day's own hours, and each break it has beyond the fixed ones. */
export function deriveRows(templates: ScheduleTemplate[], pattern: WorkingHoursPattern): ExceptionalRow[] {
  const fixed = new Set(pattern.breaks.map(windowKey));
  const rows: ExceptionalRow[] = [];
  for (const template of [...templates].sort((a, b) => a.weekday - b.weekday)) {
    if (pattern.daysOff.includes(template.weekday)) continue;
    if (template.startTime !== pattern.startTime || template.endTime !== pattern.endTime) {
      rows.push({ id: newRowId(), weekday: template.weekday, kind: "hours", startTime: template.startTime, endTime: template.endTime });
    }
    for (const brk of [...template.breaks].sort(byStart)) {
      if (!fixed.has(windowKey(brk))) rows.push({ id: newRowId(), weekday: template.weekday, kind: "break", startTime: brk.startTime, endTime: brk.endTime });
    }
  }
  return rows;
}

/** Every working day takes the hours and fixed breaks; an hours row replaces its weekday's hours, a break row adds a break; rest days are not built. */
export function buildTemplates(pattern: WorkingHoursPattern, rows: ExceptionalRow[]): ScheduleTemplate[] {
  return ALL_WEEKDAYS.filter((weekday) => !pattern.daysOff.includes(weekday)).map((weekday) => {
    const own = rows.filter((row) => row.weekday === weekday);
    const hours = own.filter((row) => row.kind === "hours").at(-1);
    const breaks = [...pattern.breaks, ...own.filter((row) => row.kind === "break")].map(({ startTime, endTime }) => ({ startTime, endTime }));
    const unique = [...new Map(breaks.map((b) => [windowKey(b), b])).values()].sort(byStart);
    return {
      weekday, startTime: hours?.startTime ?? pattern.startTime, endTime: hours?.endTime ?? pattern.endTime,
      validFrom: pattern.validFrom, validTo: pattern.validTo, breaks: unique.map((b) => ({ ...b, label: "" })),
    };
  });
}
