// ATTENDANCE-DESIGN v2 §3, §5-6: every rule of the day, the press's location verdict and the salary, one row each, checkable by hand.
// November 2026: 30 days, Fridays 6, 13, 20, 27 and Saturdays 7, 14, 21, 28. The shift is 09:00-17:00 in UTC unless a row says otherwise.
import { dayFor, daysOfMonth, inForce, localMinutes, roundHalfUp, salaryFor, type Mark, type Session, type Shift } from "./attendance-day.ts";
import { locationVerdict } from "./attendance-location.ts";

const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00Z`);
const session = (date: string, inAt: string, outAt: string | null, id = `s-${date}-${inAt}`): Session =>
  ({ id, clinicDate: date, checkedInAt: at(date, inAt), checkedOutAt: outAt === null ? null : at(date, outAt) });
let seq = 0;
const mark = (date: string, kind: Mark["kind"], extra: Partial<Mark> = {}): Mark =>
  ({ id: `m${++seq}`, staffMemberId: "p", clinicDate: date, kind, state: null, at: null, withdrawsMarkId: null, sessionId: null, createdAt: new Date(2026, 10, 1, 0, seq), ...extra });
const SIX: Shift = { startMinute: 540, endMinute: 1020, restWeekday: 5, closedWeekdays: [5], timeZone: "UTC" };
const FIVE: Shift = { ...SIX, closedWeekdays: [5, 6] };
const day = (date: string, sessions: Session[], marks: Mark[] = [], shift = SIX, today = "2026-11-30") => dayFor({ date, today, shift, sessions, marks });

describe("one person's day (§5)", () => {
  test.each([
    ["on time is present, with nothing late and no overtime", day("2026-11-02", [session("2026-11-02", "09:00", "17:00")]), { letter: "P", lateMinutes: 0, overtimeMinutes: 0, workedMinutes: 480 }],
    ["twenty minutes after the shift start is late by twenty", day("2026-11-02", [session("2026-11-02", "09:20", "17:00")]), { letter: "L", lateMinutes: 20 }],
    ["leaving ninety minutes after the shift end is ninety of overtime", day("2026-11-02", [session("2026-11-02", "09:00", "18:30")]), { letter: "P", overtimeMinutes: 90 }],
    ["arriving early is not overtime", day("2026-11-02", [session("2026-11-02", "08:00", "17:00")]), { letter: "P", overtimeMinutes: 0, workedMinutes: 540 }],
    ["lateness counts from the first session; overtime from the last check-out", day("2026-11-02", [session("2026-11-02", "09:10", "12:00"), session("2026-11-02", "13:00", "17:30")]), { letter: "L", lateMinutes: 10, overtimeMinutes: 30 }],
    ["work on the rest day is all overtime (v1 ruling kept)", day("2026-11-06", [session("2026-11-06", "10:00", "13:00")]), { letter: "P", overtimeMinutes: 180, lateMinutes: 0 }],
    ["work on a branch holiday is all overtime", day("2026-11-10", [session("2026-11-10", "10:00", "12:00")], [mark("2026-11-10", "HOLIDAY", { staffMemberId: null })]), { letter: "P", overtimeMinutes: 120 }],
    ["a branch holiday is H and not an open day", day("2026-11-10", [], [mark("2026-11-10", "HOLIDAY", { staffMemberId: null })]), { letter: "H", branchOpen: false }],
    ["the person's rest day is R", day("2026-11-06", []), { letter: "R", branchOpen: false }],
    ["a 5-day branch's second closed day is R", day("2026-11-07", [], [], FIVE), { letter: "R", branchOpen: false }],
    ["in a 6-day branch Saturday is open, and missed it is A", day("2026-11-07", []), { letter: "A", branchOpen: true }],
    ["today with nothing yet is blank, not absent", day("2026-11-30", [], [], SIX, "2026-11-30"), { letter: "" }],
    ["the admin's A on a worked day is absent, with no overtime", day("2026-11-02", [session("2026-11-02", "09:00", "19:00")], [mark("2026-11-02", "STATE", { state: "ABSENT" })]), { letter: "A", overtimeMinutes: 0, overridden: true }],
    ["the admin's P on a late day clears the lateness", day("2026-11-02", [session("2026-11-02", "09:40", "17:00")], [mark("2026-11-02", "STATE", { state: "PRESENT" })]), { letter: "P", lateMinutes: 0 }],
    ["the admin's V is leave", day("2026-11-04", [], [mark("2026-11-04", "STATE", { state: "LEAVE" })]), { letter: "V" }],
    ["the latest state wins", day("2026-11-04", [], [mark("2026-11-04", "STATE", { state: "LEAVE" }), mark("2026-11-04", "STATE", { state: "PRESENT" })]), { letter: "P" }],
    ["a withdrawn state leaves the computed letter", (() => { const v = mark("2026-11-04", "STATE", { state: "LEAVE" }); return day("2026-11-04", [], [v, mark("2026-11-04", "WITHDRAW", { withdrawsMarkId: v.id })]); })(), { letter: "A" }],
    ["arriving before the approved 10:00 is late but all excused", day("2026-11-02", [session("2026-11-02", "09:30", "17:00")], [mark("2026-11-02", "EXCUSE_LATENESS", { at: at("2026-11-02", "10:00") })]),
      { letter: "L", lateMinutes: 30, excused: true, excusedMinutes: 30 }],
    ["arriving at 10:20 after an approved 10:00 excuses 60 and leaves 20", day("2026-11-02", [session("2026-11-02", "10:20", "17:00")], [mark("2026-11-02", "EXCUSE_LATENESS", { at: at("2026-11-02", "10:00") })]),
      { letter: "L", lateMinutes: 80, excusedMinutes: 60 }],
    ["an approved time before the shift start excuses nothing", day("2026-11-02", [session("2026-11-02", "09:15", "17:00")], [mark("2026-11-02", "EXCUSE_LATENESS", { at: at("2026-11-02", "08:30") })]),
      { letter: "L", lateMinutes: 15, excusedMinutes: 0, excused: false }],
    ["the admin's corrected check-in is what counts", day("2026-11-02", [session("2026-11-02", "09:40", "17:00", "x")], [mark("2026-11-02", "CHECK_IN_SET", { sessionId: "x", at: at("2026-11-02", "09:00") })]), { letter: "P", lateMinutes: 0 }],
    ["a forgotten check-out is open and counts no hours", day("2026-11-02", [session("2026-11-02", "09:00", null)]), { letter: "P", open: true, workedMinutes: 0, overtimeMinutes: 0 }],
    ["the shift is read in the clinic's zone", dayFor({ date: "2026-11-02", today: "2026-11-30", shift: { ...SIX, timeZone: "Etc/GMT-2" }, sessions: [session("2026-11-02", "07:05", "15:00")], marks: [] }), { letter: "L", lateMinutes: 5 }],
  ])("%s", (_name, actual, expected) => {
    expect(actual).toMatchObject(expected);
  });

  test("a withdrawal withdraws only the mark it names", () => {
    const a = mark("2026-11-04", "STATE", { state: "LEAVE" });
    const b = mark("2026-11-05", "STATE", { state: "LEAVE" });
    expect(inForce([a, b, mark("2026-11-04", "WITHDRAW", { withdrawsMarkId: a.id })]).map((m) => m.id)).toEqual([b.id]);
  });

  test("local minutes run past midnight for a check-out after it", () => {
    expect(localMinutes(new Date("2026-11-03T01:00:00Z"), "2026-11-02", "UTC")).toBe(1500);
  });
});

describe("a press's location (§3)", () => {
  const point = { latitude: 30.0444, longitude: 31.2357, radiusM: 200 };
  test.each([
    ["inside the radius, accurate", { kind: "POSITION", latitude: 30.045, longitude: 31.236, accuracyM: 25 }, { ok: true }],
    ["outside the radius", { kind: "POSITION", latitude: 30.0534, longitude: 31.2357, accuracyM: 20 }, { ok: false, reason: "OUTSIDE_RADIUS" }],
    ["inside but less accurate than the radius", { kind: "POSITION", latitude: 30.0445, longitude: 31.2358, accuracyM: 900 }, { ok: false, reason: "LOCATION_INACCURATE" }],
    ["permission refused", { kind: "REFUSED" }, { ok: false, reason: "LOCATION_REFUSED" }],
    ["unavailable", { kind: "UNAVAILABLE" }, { ok: false, reason: "LOCATION_UNAVAILABLE" }],
  ] as const)("%s", (_name, reported, expected) => {
    expect(locationVerdict(point, reported)).toMatchObject(expected);
  });
  test("a branch with no point refuses every press", () => {
    expect(locationVerdict(null, { kind: "POSITION", latitude: 30, longitude: 31, accuracyM: 10 })).toEqual({ ok: false, reason: "NO_POINT", distanceM: null });
  });
});

describe("the month's salary (§6)", () => {
  const month = (shift: Shift, worked: Record<string, Session[]>, marks: Mark[] = []) =>
    daysOfMonth("2026-11").map((date) => dayFor({ date, today: "2026-12-01", shift, sessions: worked[date] ?? [], marks }));
  const fullMonth = (shift: Shift) => Object.fromEntries(daysOfMonth("2026-11")
    .filter((date) => !shift.closedWeekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay()))
    .map((date) => [date, [session(date, "09:00", "17:00")]]));

  test("a 6-day branch: 26 open days, day wage 200.00, hourly 25.00, one absence, 30 late, 90 of overtime", () => {
    const worked = fullMonth(SIX);
    delete worked["2026-11-03"];
    worked["2026-11-04"] = [session("2026-11-04", "09:30", "17:00")];
    worked["2026-11-05"] = [session("2026-11-05", "09:00", "18:30")];
    expect(salaryFor({ days: month(SIX, worked), shiftMinutes: 480, salaryMinor: 520_000, multiplier: 1 })).toEqual({
      salaryMinor: 520_000, workingDays: 26, dayWageMinor: 20_000, hourlyRateMinor: 2_500, lateMinutes: 30, absentDays: 1, overtimeMinutes: 90, multiplier: 1,
      overtimeMinor: 3_750, absenceMinor: 20_000, latenessMinor: 1_250, computedMinor: 520_000 + 3_750 - 1_250 - 20_000,
    });
  });

  test("a 5-day branch: 22 open days, and a branch holiday makes 21, day wage rounded once", () => {
    expect(salaryFor({ days: month(FIVE, fullMonth(FIVE)), shiftMinutes: 480, salaryMinor: 440_000, multiplier: 1 })).toMatchObject({ workingDays: 22, dayWageMinor: 20_000, computedMinor: 440_000 });
    const holiday = mark("2026-11-10", "HOLIDAY", { staffMemberId: null });
    const worked = fullMonth(FIVE);
    delete worked["2026-11-10"];
    expect(salaryFor({ days: month(FIVE, worked, [holiday]), shiftMinutes: 480, salaryMinor: 440_000, multiplier: 1 }))
      .toMatchObject({ workingDays: 21, dayWageMinor: roundHalfUp(440_000 / 21), hourlyRateMinor: roundHalfUp((roundHalfUp(440_000 / 21) * 60) / 480), absentDays: 0 });
  });

  test("approved leave and excused lateness are not deducted; overtime takes the multiplier", () => {
    const worked = fullMonth(SIX);
    delete worked["2026-11-03"];
    worked["2026-11-04"] = [session("2026-11-04", "09:30", "17:00")];
    worked["2026-11-05"] = [session("2026-11-05", "09:00", "18:00")];
    const marks = [mark("2026-11-03", "STATE", { state: "LEAVE" }), mark("2026-11-04", "EXCUSE_LATENESS", { at: at("2026-11-04", "10:00") })];
    expect(salaryFor({ days: month(SIX, worked, marks), shiftMinutes: 480, salaryMinor: 520_000, multiplier: 1.5 }))
      .toMatchObject({ absentDays: 0, lateMinutes: 0, absenceMinor: 0, latenessMinor: 0, overtimeMinutes: 60, overtimeMinor: 3_750, computedMinor: 523_750 });
  });

  test("lateness past the approved time is deducted by the minute: 10:40 against an approved 10:00 deducts 40 minutes", () => {
    const worked = fullMonth(SIX);
    worked["2026-11-04"] = [session("2026-11-04", "10:40", "17:00")];
    const marks = [mark("2026-11-04", "EXCUSE_LATENESS", { at: at("2026-11-04", "10:00") })];
    expect(salaryFor({ days: month(SIX, worked, marks), shiftMinutes: 480, salaryMinor: 520_000, multiplier: 1 }))
      .toMatchObject({ lateMinutes: 40, latenessMinor: roundHalfUp((40 * 2_500) / 60) });
  });

  test("a shorter shift raises the hourly rate from the same day wage", () => {
    expect(salaryFor({ days: month(SIX, fullMonth(SIX)), shiftMinutes: 360, salaryMinor: 100_000, multiplier: 1 }))
      .toMatchObject({ dayWageMinor: 3_846, hourlyRateMinor: roundHalfUp((3_846 * 60) / 360) });
  });
});
