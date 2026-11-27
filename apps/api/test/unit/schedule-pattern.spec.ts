import { buildTemplates, deriveRows, inferPattern, type ExceptionalRow, type WorkingHoursPattern } from "../../../web/src/features/schedules/pattern.ts";
import type { ScheduleTemplate } from "../../../web/src/features/schedules/schedules-api.ts";

/**
 * The working-hours pattern and its exceptional rows (SCHEDULE-DESIGN, restructured 2026-11-26), and the founder's first question:
 * when the hours change after a day has its own, does the day keep them? It does: a day's own hours are a row, and a pattern change
 * does not touch a row. This spec reaches across into `apps/web` because `pattern.ts` is pure and loads standalone.
 */
const PATTERN: WorkingHoursPattern = { startTime: "09:00", endTime: "17:00", validFrom: "2026-09-01", validTo: null, daysOff: [5, 6], breaks: [] };
const template = (over: Partial<ScheduleTemplate> & { weekday: number }): ScheduleTemplate =>
  ({ startTime: "09:00", endTime: "17:00", validFrom: "2026-09-01", validTo: null, breaks: [], ...over });
const hoursRow = (weekday: number, startTime: string, endTime: string): ExceptionalRow => ({ id: `r${weekday}`, weekday, kind: "hours", startTime, endTime });
const line = (rows: ScheduleTemplate[]) => rows.map((t) => `${t.weekday}:${t.startTime}-${t.endTime}`);

describe("working-hours pattern", () => {
  describe("generating the week", () => {
    it("creates one row per working day and none for the rest days", () => {
      const built = buildTemplates(PATTERN, []);
      expect(built.map((t) => t.weekday)).toEqual([0, 1, 2, 3, 4]);
      expect(built.every((t) => t.startTime === "09:00" && t.endTime === "17:00")).toBe(true);
    });

    it("handles Friday-only, the other common Egyptian week", () => {
      expect(buildTemplates({ ...PATTERN, daysOff: [5] }, []).map((t) => t.weekday)).toEqual([0, 1, 2, 3, 4, 6]);
    });

    it("drops a day that becomes a rest day, with its rows", () => {
      expect(buildTemplates({ ...PATTERN, daysOff: [4, 5, 6] }, [hoursRow(4, "10:00", "12:00")]).map((t) => t.weekday)).toEqual([0, 1, 2, 3]);
    });
  });

  describe("a day's own hours survive a pattern change — the founder's question", () => {
    it("keeps the row's hours when the pattern's hours change, and moves every other day", () => {
      const built = buildTemplates({ ...PATTERN, endTime: "21:00" }, [hoursRow(4, "09:00", "18:00")]);
      expect(line(built)).toEqual(["0:09:00-21:00", "1:09:00-21:00", "2:09:00-21:00", "3:09:00-21:00", "4:09:00-18:00"]);
    });

    it("applies the validity period to every day, a day with its own hours included", () => {
      const built = buildTemplates({ ...PATTERN, validFrom: "2026-10-01", validTo: "2026-12-31" }, [hoursRow(4, "09:00", "18:00")]);
      expect(built.every((t) => t.validFrom === "2026-10-01" && t.validTo === "2026-12-31")).toBe(true);
    });
  });

  describe("inferring the pattern from stored rows", () => {
    it("defaults an empty schedule to Sunday–Thursday", () => {
      const inferred = inferPattern([], "2026-09-01");
      expect(inferred.daysOff).toEqual([5, 6]);
      expect(inferred.validFrom).toBe("2026-09-01");
    });

    it("takes the hours the most days share, not the first day's, and the odd day is a row", () => {
      const rows = [template({ weekday: 0, endTime: "18:00" }), template({ weekday: 1 }), template({ weekday: 2 }), template({ weekday: 3 })];
      const inferred = inferPattern(rows, "2026-09-01");
      expect(inferred.endTime).toBe("17:00");
      expect(deriveRows(rows, inferred).map((row) => `${row.weekday}:${row.kind}:${row.endTime}`)).toEqual(["0:hours:18:00"]);
    });

    it("round-trips: inferring, deriving and building changes nothing", () => {
      const rows = [template({ weekday: 0 }), template({ weekday: 1 }), template({ weekday: 4, endTime: "18:00" })];
      const inferred = inferPattern(rows, "2026-09-01");
      expect(line(buildTemplates(inferred, deriveRows(rows, inferred)))).toEqual(["0:09:00-17:00", "1:09:00-17:00", "4:09:00-18:00"]);
    });

    it("is deterministic when two sets of hours are equally common", () => {
      const rows = [template({ weekday: 0, endTime: "18:00" }), template({ weekday: 3 })];
      expect(inferPattern(rows, "2026-09-01").endTime).toBe("18:00"); // ties go to the earliest day
    });
  });
});
