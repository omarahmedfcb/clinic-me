// The shared clock (founder's review of #290, 2026-11-15): 12-hour with ص/م or AM/PM by the interface locale, pinned string by string.
import { describe, expect, test } from "vitest";
import { DISPLAY_TIME_ZONE } from "../lib/clinic-time-zone.ts";
import { dateFormatter, dateTimeFormatter, formatClock, formatDate, formatTime, timeFormatter } from "./time.ts";

const RLI = "⁧";
const PDI = "⁩";
const ar = (text: string) => `${RLI}${text}${PDI}`;

describe("the shared time formatter", () => {
  test.each([
    ["00:00", "12:00 ص", "12:00 AM"],
    ["00:05", "12:05 ص", "12:05 AM"],
    ["09:05", "9:05 ص", "9:05 AM"],
    ["11:59", "11:59 ص", "11:59 AM"],
    ["12:00", "12:00 م", "12:00 PM"],
    ["13:30", "1:30 م", "1:30 PM"],
    ["23:59", "11:59 م", "11:59 PM"],
  ])("%s reads %s in Arabic and %s in English", (clock, arabic, english) => {
    expect(formatClock(clock, "ar")).toBe(ar(arabic));
    expect(formatClock(clock, "en")).toBe(english);
  });

  test("an instant is read in the zone it is given, not the device's, and follows the interface locale", () => {
    const at = "2026-11-15T07:05:00.000Z";
    expect(formatTime(at, "ar", "UTC")).toBe(ar("7:05 ص"));
    expect(formatTime(at, "en", "UTC")).toBe("7:05 AM");
    expect(timeFormatter("en", { timeZone: "Africa/Cairo" }).format(at)).toBe("9:05 AM");
    expect(timeFormatter("ar", { timeZone: "Africa/Cairo" }).format(new Date(at))).toBe(ar("9:05 ص"));
  });

  test("a date and time together carry the same clock, and digits are Latin", () => {
    const text = dateTimeFormatter("ar", { timeZone: "UTC" }).format("2026-11-15T14:00:00.000Z");
    expect(text.endsWith(`، ${ar("2:00 م")}⁩`)).toBe(true);
    expect(text).toContain("2026");
    expect(dateTimeFormatter("en", { timeZone: "UTC" }).format("2026-11-15T14:00:00.000Z")).toMatch(/2026, 2:00 PM$/);
  });

  test("the date and the time each sit in their own isolate, inside one, so Arabic reads «2026/11/17، 9:10 ص» in order (#295 review)", () => {
    const at = "2026-11-17T07:10:00Z";
    expect(dateTimeFormatter("ar", { timeZone: "Africa/Cairo" }).format(at))
      .toBe("⁧⁧17‏/11‏/2026⁩، ⁧9:10 ص⁩⁩");
    expect(dateTimeFormatter("en", { timeZone: "Africa/Cairo" }).format(at)).toBe("Nov 17, 2026, 9:10 AM");
  });

  test("an Arabic date sits in its own isolate, so «20 أكتوبر 25» never reads «20 25 أكتوبر» in a left-to-right chart (2026-11-21)", () => {
    const day = dateFormatter("ar", { date: { day: "numeric", month: "short", year: "2-digit" } });
    expect(day.format("2025-10-20")).toBe("⁧20 أكتوبر 25⁩");
    expect(dateFormatter("en", { date: { day: "numeric", month: "short", year: "2-digit" } }).format("2025-10-20")).toBe("Oct 20, 25");
  });

  test("a date: an instant in the clinic's zone, a calendar date exactly as written", () => {
    const en = dateFormatter("en", { date: { year: "numeric", month: "2-digit", day: "2-digit" } });
    expect(en.format("2026-11-14T23:00:00.000Z")).toBe(en.format("2026-11-15"));
    expect(en.format(new Date("2026-11-14T23:00:00.000Z"))).toBe(en.format("2026-11-15"));
    expect(en.format("2026-11-15")).toBe(en.format("2026-11-15T00:00:00.000Z"));
    expect(dateFormatter("en", { timeZone: "America/New_York", date: { day: "numeric" } }).format("2026-11-15")).toBe("15");
    expect(formatDate("not a date", "ar")).toBe("");
  });

  test("with no zone given, dates and times are the clinic's, never the device's, at every hour of a day", () => {
    const shape: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit" };
    const hours = Array.from({ length: 24 }, (_, h) => new Date(Date.UTC(2026, 10, 15, h, 30)));
    const viaDefault = hours.map((at) => [dateFormatter("en", { date: shape }).format(at), timeFormatter("en").format(at)]);
    const viaClinic = hours.map((at) => [
      dateFormatter("en", { date: shape, timeZone: DISPLAY_TIME_ZONE }).format(at), timeFormatter("en", { timeZone: DISPLAY_TIME_ZONE }).format(at),
    ]);
    expect(viaDefault).toEqual(viaClinic);
  });

  test("an unreadable value prints nothing rather than a wrong time", () => {
    expect(formatTime("not a date", "ar")).toBe("");
    expect(formatClock("", "en")).toBe("");
  });
});
