// "Today" is the clinic's today: at 01:00 in Cairo the UTC date is still yesterday, and the day view used to open there.
import { describe, expect, test } from "vitest";
import { clinicDate, clinicHour, clinicMonth, clinicOffsetMinutes, clinicToday } from "./clinic-clock.ts";

describe("the clinic's clock", () => {
  test("at 01:00 in Cairo, today is the clinic's date, not the UTC one", () => {
    const oneAmCairo = new Date("2026-11-14T23:00:00.000Z");
    expect(oneAmCairo.toISOString().slice(0, 10)).toBe("2026-11-14");
    expect(clinicToday(oneAmCairo)).toBe("2026-11-15");
    expect(clinicHour(oneAmCairo)).toBe(1);
  });

  test("the month and the offset follow the clinic's zone, summer time included", () => {
    expect(clinicMonth(new Date("2026-11-30T23:30:00.000Z"))).toBe("2026-12");
    expect(clinicOffsetMinutes(new Date("2026-11-15T10:00:00.000Z"))).toBe(120);
    expect(clinicOffsetMinutes(new Date("2026-07-15T10:00:00.000Z"))).toBe(180);
  });

  test("another zone can be named, for a clinic that is not in Cairo", () => {
    expect(clinicDate(new Date("2026-11-15T03:00:00.000Z"), "America/New_York")).toBe("2026-11-14");
  });
});
