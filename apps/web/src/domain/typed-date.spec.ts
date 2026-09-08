import { describe, expect, test } from "vitest";
import { formatTypedDate, parseTypedDate } from "./typed-date.ts";

/** Q31. `today` is a parameter, never read here — a boundary that reads its own clock cannot be tested at it. */
const TODAY = new Date("2026-09-08T00:00:00Z");

describe("parsing dd/mm/yyyy", () => {
  test("day first, because that is how the date is written here", () => {
    const result = parseTypedDate("03/04/1990", TODAY);
    expect(result).toEqual({ ok: true, iso: "1990-04-03" });
  });

  test("single digits are accepted and padded", () => {
    expect(parseTypedDate("3/4/1990", TODAY)).toEqual({ ok: true, iso: "1990-04-03" });
  });

  test("an impossible day is refused, not rolled into the next month", () => {
    expect(parseTypedDate("31/02/1990", TODAY)).toEqual({ ok: false, problem: "IMPOSSIBLE" });
    expect(parseTypedDate("00/01/1990", TODAY)).toEqual({ ok: false, problem: "IMPOSSIBLE" });
    expect(parseTypedDate("01/13/1990", TODAY)).toEqual({ ok: false, problem: "IMPOSSIBLE" });
  });

  test("a future date is refused — past years only", () => {
    expect(parseTypedDate("09/09/2026", TODAY)).toEqual({ ok: false, problem: "FUTURE" });
    expect(parseTypedDate("01/01/2030", TODAY)).toEqual({ ok: false, problem: "FUTURE" });
  });

  test("today is allowed, because a newborn is registered on the day of birth", () => {
    expect(parseTypedDate("08/09/2026", TODAY)).toEqual({ ok: true, iso: "2026-09-08" });
  });

  test("anything that is not the shape is a format problem, not a wrong date", () => {
    // Worth separating: "you typed it wrong" and "that day does not exist" ask for different fixes.
    for (const input of ["", "1990", "1990-04-03", "3-4-1990", "abc", "3/4/90"]) {
      expect(parseTypedDate(input, TODAY)).toEqual({ ok: false, problem: "FORMAT" });
    }
  });
});

describe("formatting back", () => {
  test("ISO becomes what the field shows, so the national ID can fill an editable box", () => {
    expect(formatTypedDate("1990-04-03")).toBe("03/04/1990");
    expect(formatTypedDate("1990-04-03T00:00:00.000Z")).toBe("03/04/1990");
  });

  test("nothing recorded stays empty rather than becoming a placeholder date", () => {
    expect(formatTypedDate(null)).toBe("");
    expect(formatTypedDate("")).toBe("");
  });
});
