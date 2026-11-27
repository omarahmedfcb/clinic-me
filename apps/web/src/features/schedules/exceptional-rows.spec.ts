// Ruled 2026-11-26: the doctor's hours carry one or more fixed breaks; «مواعيد استثنائية» is one list of rows, a working weekday with
// from, to and a kind (exceptional hours or a break), from which the weekly rows the schema stores are built. The schema is unchanged.
import { describe, expect, test } from "vitest";
import { buildTemplates, deriveRows, inferPattern, type ExceptionalRow, type WorkingHoursPattern } from "./pattern.ts";
import type { ScheduleTemplate } from "./schedules-api.ts";

const lunch = { startTime: "13:00", endTime: "13:30", label: "" };
const prayer = { startTime: "12:00", endTime: "12:20", label: "" };
const day = (weekday: number, breaks: ScheduleTemplate["breaks"] = [], hours: [string, string] = ["09:00", "17:00"]): ScheduleTemplate =>
  ({ weekday, startTime: hours[0], endTime: hours[1], validFrom: "2026-01-01", validTo: null, breaks });
const pattern = (breaks: WorkingHoursPattern["breaks"], daysOff = [5, 6]): WorkingHoursPattern =>
  ({ startTime: "09:00", endTime: "17:00", validFrom: "2026-01-01", validTo: null, daysOff, breaks });
const row = (weekday: number, kind: ExceptionalRow["kind"], startTime: string, endTime: string): ExceptionalRow => ({ id: `${weekday}-${kind}-${startTime}`, weekday, kind, startTime, endTime });
const strip = (rows: ExceptionalRow[]) => rows.map(({ id: _id, ...rest }) => rest);

describe("the fixed breaks", () => {
  test("are the breaks most working days share, all of them, and none when most days have none", () => {
    expect(inferPattern([day(0, [lunch, prayer]), day(1, [prayer, lunch]), day(2)], "2026-01-01").breaks)
      .toEqual([{ startTime: "12:00", endTime: "12:20" }, { startTime: "13:00", endTime: "13:30" }]);
    expect(inferPattern([day(0, [lunch]), day(1), day(2)], "2026-01-01").breaks).toEqual([]);
    expect(inferPattern([], "2026-01-01").breaks).toEqual([]);
  });
});

describe("the exceptional rows", () => {
  test("a day with other hours is an hours row, a break beyond the fixed ones a break row, and nothing else is a row", () => {
    const stored = [day(0, [lunch]), day(1, [lunch], ["10:00", "15:00"]), day(2, [lunch, prayer]), day(3, [lunch]), day(4, [lunch])];
    const shape = inferPattern(stored, "2026-01-01");
    expect(strip(deriveRows(stored, shape))).toEqual([
      { weekday: 1, kind: "hours", startTime: "10:00", endTime: "15:00" },
      { weekday: 2, kind: "break", startTime: "12:00", endTime: "12:20" },
    ]);
  });

  test("build: every working day takes the hours and the fixed breaks; a row changes its own weekday only; a rest day is never built", () => {
    const built = buildTemplates(pattern([{ startTime: "13:00", endTime: "13:30" }], [5]), [row(1, "hours", "10:00", "15:00"), row(2, "break", "11:00", "11:15"), row(5, "break", "11:00", "11:15")]);
    expect(built.map((t) => t.weekday)).toEqual([0, 1, 2, 3, 4, 6]);
    const of = (weekday: number) => built.find((t) => t.weekday === weekday)!;
    expect([of(1).startTime, of(1).endTime]).toEqual(["10:00", "15:00"]);
    expect([of(0).startTime, of(0).endTime]).toEqual(["09:00", "17:00"]);
    expect(of(2).breaks.map((b) => `${b.startTime}-${b.endTime}`)).toEqual(["11:00-11:15", "13:00-13:30"]);
    expect(of(3).breaks.map((b) => `${b.startTime}-${b.endTime}`)).toEqual(["13:00-13:30"]);
    expect(built.every((t) => t.validFrom === "2026-01-01" && t.validTo === null)).toBe(true);
  });

  test("what is stored reads back as the same pattern and rows, so saving without a change changes nothing", () => {
    const stored = [day(0, [lunch]), day(1, [lunch], ["10:00", "15:00"]), day(2, [lunch, prayer]), day(3, [lunch]), day(4, [lunch])];
    const shape = inferPattern(stored, "2026-01-01");
    const again = buildTemplates(shape, deriveRows(stored, shape));
    const key = (rows: ScheduleTemplate[]) => rows.map((t) => `${t.weekday} ${t.startTime}-${t.endTime} ${t.breaks.map((b) => `${b.startTime}-${b.endTime}`).sort().join(",")}`);
    expect(key(again)).toEqual(key(stored));
  });
});
