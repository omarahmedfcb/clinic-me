// ATTENDANCE-DESIGN v2 §5-6: one person's day as a letter, with lateness from the shift start and overtime from its end, and the month's
// salary from the branch's open days; pure, the zone and the reference day parameters. Each line rounds once, so the total adds up.

export type MarkKind = "STATE" | "HOLIDAY" | "CHECK_IN_SET" | "CHECK_OUT_SET" | "EXCUSE_LATENESS" | "WITHDRAW";
export type DayState = "PRESENT" | "ABSENT" | "LATE" | "REST" | "HOLIDAY" | "LEAVE";
export type Letter = "P" | "A" | "L" | "R" | "H" | "V" | "";
export interface Mark {
  id: string; staffMemberId: string | null; clinicDate: string; kind: MarkKind; state: DayState | null; at: Date | null;
  withdrawsMarkId: string | null; sessionId: string | null; createdAt: Date;
}
export interface Session { id: string; clinicDate: string; checkedInAt: Date; checkedOutAt: Date | null }
export interface Shift { startMinute: number; endMinute: number; restWeekday: number; closedWeekdays: readonly number[]; timeZone: string }
export interface Day {
  date: string; letter: Letter; branchOpen: boolean; overridden: boolean; workedMinutes: number; lateMinutes: number; excused: boolean; excusedMinutes: number;
  overtimeMinutes: number; open: boolean;
}

const LETTER: Record<DayState, Letter> = { PRESENT: "P", ABSENT: "A", LATE: "L", REST: "R", HOLIDAY: "H", LEAVE: "V" };

export function inForce(marks: readonly Mark[]): Mark[] {
  const withdrawn = new Set(marks.filter((mark) => mark.kind === "WITHDRAW").map((mark) => mark.withdrawsMarkId));
  return marks.filter((mark) => mark.kind !== "WITHDRAW" && !withdrawn.has(mark.id));
}

const latest = <T extends { createdAt: Date }>(rows: readonly T[]): T | undefined =>
  [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

export function corrected(session: Session, marks: readonly Mark[]): { inAt: Date; outAt: Date | null } {
  const forSession = marks.filter((mark) => mark.sessionId === session.id);
  const inSet = latest(forSession.filter((mark) => mark.kind === "CHECK_IN_SET"));
  const outSet = latest(forSession.filter((mark) => mark.kind === "CHECK_OUT_SET"));
  return { inAt: inSet?.at ?? session.checkedInAt, outAt: outSet?.at ?? session.checkedOutAt };
}

export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export function localMinutes(instant: Date, date: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US-u-nu-latn", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  const days = (Date.UTC(read("year"), read("month") - 1, read("day")) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000;
  return days * 1440 + read("hour") * 60 + read("minute");
}

export function dayFor(input: { date: string; today: string; shift: Shift; sessions: readonly Session[]; marks: readonly Mark[] }): Day {
  const active = inForce(input.marks);
  const marks = active.filter((mark) => mark.clinicDate === input.date);
  const branchHoliday = marks.some((mark) => mark.kind === "HOLIDAY" && mark.staffMemberId === null);
  const weekday = weekdayOf(input.date);
  const branchOpen = !branchHoliday && !input.shift.closedWeekdays.includes(weekday);
  const calendar: "WORK" | "REST" | "HOLIDAY" = branchHoliday ? "HOLIDAY" : !branchOpen || weekday === input.shift.restWeekday ? "REST" : "WORK";
  const times = input.sessions.filter((s) => s.clinicDate === input.date).map((s) => corrected(s, active)).sort((a, b) => a.inAt.getTime() - b.inAt.getTime());
  const closed = times.filter((t): t is { inAt: Date; outAt: Date } => t.outAt !== null);
  const workedMinutes = closed.reduce((sum, t) => sum + Math.max(0, Math.round((t.outAt.getTime() - t.inAt.getTime()) / 60_000)), 0);
  const minute = (at: Date) => localMinutes(at, input.date, input.shift.timeZone);
  const computedLate = times.length === 0 ? 0 : Math.max(0, minute(times[0]!.inAt) - input.shift.startMinute);
  const lastOut = closed.length === 0 ? null : Math.max(...closed.map((t) => minute(t.outAt)));
  const override = latest(marks.filter((mark) => mark.kind === "STATE"))?.state ?? null;
  const excuse = latest(marks.filter((mark) => mark.kind === "EXCUSE_LATENESS" && mark.at !== null));
  const excusedUntil = excuse === undefined ? input.shift.startMinute : Math.max(input.shift.startMinute, minute(excuse.at!));

  const base: Letter = times.length > 0 ? (calendar === "WORK" && computedLate > 0 ? "L" : "P")
    : calendar === "HOLIDAY" ? "H" : calendar === "REST" ? "R" : input.date < input.today ? "A" : "";
  const letter = override === null ? base : LETTER[override];
  const offDay = letter === "R" || letter === "H" || (override === null && calendar !== "WORK");
  const lateMinutes = letter === "L" ? computedLate : 0;
  const excusedMinutes = Math.min(lateMinutes, excusedUntil - input.shift.startMinute);
  const overtimeMinutes = letter === "A" || letter === "V" ? 0 : offDay ? workedMinutes : lastOut === null ? 0 : Math.max(0, lastOut - input.shift.endMinute);
  return { date: input.date, letter, branchOpen, overridden: override !== null, workedMinutes, lateMinutes, excused: excusedMinutes > 0, excusedMinutes, overtimeMinutes,
    open: times.some((t) => t.outAt === null) };
}

export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export const roundHalfUp = (value: number): number => Math.floor(value + 0.5 + 1e-9);

export interface Salary {
  salaryMinor: number; workingDays: number; dayWageMinor: number; hourlyRateMinor: number; lateMinutes: number; absentDays: number;
  overtimeMinutes: number; multiplier: number; overtimeMinor: number; absenceMinor: number; latenessMinor: number; computedMinor: number;
}

export function salaryFor(input: { days: readonly Day[]; shiftMinutes: number; salaryMinor: number; multiplier: number }): Salary {
  const workingDays = input.days.filter((day) => day.branchOpen).length;
  const dayWageMinor = workingDays === 0 ? 0 : roundHalfUp(input.salaryMinor / workingDays);
  const hourlyRateMinor = input.shiftMinutes <= 0 ? 0 : roundHalfUp((dayWageMinor * 60) / input.shiftMinutes);
  const lateMinutes = input.days.reduce((sum, day) => sum + day.lateMinutes - day.excusedMinutes, 0);
  const absentDays = input.days.filter((day) => day.letter === "A").length;
  const overtimeMinutes = input.days.reduce((sum, day) => sum + day.overtimeMinutes, 0);
  const latenessMinor = roundHalfUp((lateMinutes * hourlyRateMinor) / 60);
  const absenceMinor = absentDays * dayWageMinor;
  const overtimeMinor = roundHalfUp(((overtimeMinutes * hourlyRateMinor) / 60) * input.multiplier);
  return {
    salaryMinor: input.salaryMinor, workingDays, dayWageMinor, hourlyRateMinor, lateMinutes, absentDays, overtimeMinutes, multiplier: input.multiplier,
    overtimeMinor, absenceMinor, latenessMinor, computedMinor: input.salaryMinor + overtimeMinor - latenessMinor - absenceMinor,
  };
}
