// CHARTS-DESIGN §11.1, pinned: EDD = LMP + 280 days, the ultrasound EDD, gestational age from the EDD, and ACOG CO 700's thresholds.
import { eddFromLmp, eddFromScan, gestationalAge, redatingAdvice, redatingThresholdDays } from "./pregnancy.ts";

describe("pregnancy dates", () => {
  test("the EDD is 280 days after the first day of the LMP, across a month and a leap day", () => {
    expect(eddFromLmp("2026-01-01")).toBe("2026-10-08");
    expect(eddFromLmp("2027-06-01")).toBe("2028-03-07");
  });

  test("an ultrasound EDD is the scan date plus what remains of 280 days", () => {
    expect(eddFromScan("2026-03-26", 11 * 7 + 2)).toBe("2026-10-13");
  });

  test("gestational age counts completed weeks and days back from the EDD", () => {
    expect(gestationalAge("2026-10-08", "2026-01-01")).toEqual({ totalDays: 0, weeks: 0, days: 0 });
    expect(gestationalAge("2026-10-08", "2026-03-15")).toEqual({ totalDays: 73, weeks: 10, days: 3 });
    expect(gestationalAge("2026-10-08", "2026-10-08")).toEqual({ totalDays: 280, weeks: 40, days: 0 });
  });

  test("ACOG CO 700's redating thresholds, at each band's edges", () => {
    expect([62, 63, 111, 112, 153, 154, 195, 196].map(redatingThresholdDays)).toEqual([5, 7, 7, 10, 10, 14, 14, 21]);
  });

  test("advice says whether the difference exceeds the threshold, and never more", () => {
    expect(redatingAdvice("2026-10-08", "2026-10-15", 10 * 7)).toEqual({ differenceDays: 7, thresholdDays: 7, supportsRedating: false });
    expect(redatingAdvice("2026-10-08", "2026-10-16", 10 * 7)).toEqual({ differenceDays: 8, thresholdDays: 7, supportsRedating: true });
    expect(redatingAdvice("2026-10-08", "2026-10-02", 8 * 7)).toEqual({ differenceDays: -6, thresholdDays: 5, supportsRedating: true });
  });
});
