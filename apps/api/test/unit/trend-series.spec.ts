// CHARTS-DESIGN §6 (T): which numbers become which series. The two breaks the design names must fail here.
import { buildTrendSeries, type TrendVisit } from "../../src/modules/clinical/trend-series.ts";

const weight = (unit: string | undefined) => ({ key: "weight", label: "Weight", type: "number", ...(unit === undefined ? {} : { unit }) });
const visit = (id: string, at: string, sections: TrendVisit["sections"], vitals: unknown = null): TrendVisit =>
  ({ visitId: id, appointmentId: `a-${id}`, at, vitals, sections });

describe("trend series (T)", () => {
  test("a unit change starts a new series rather than plotting kg against lb", () => {
    const series = buildTrendSeries([
      visit("1", "2026-01-01T09:00:00Z", [{ code: "NUTRITION", fields: [weight("kg")], values: { weight: 70 } }]),
      visit("2", "2026-02-01T09:00:00Z", [{ code: "NUTRITION", fields: [weight("kg")], values: { weight: 71 } }]),
      visit("3", "2026-03-01T09:00:00Z", [{ code: "NUTRITION", fields: [weight("lb")], values: { weight: 158 } }]),
    ]);
    expect(series.map((s) => [s.id, s.points.map((p) => p.value)])).toEqual([
      ["section:NUTRITION:weight:kg", [70, 71]],
      ["section:NUTRITION:weight:lb", [158]],
    ]);
  });

  test("the vitals weight and a section's weight stay two series, even in the same unit on the same visit", () => {
    const series = buildTrendSeries([
      visit("1", "2026-01-01T09:00:00Z", [{ code: "NUTRITION", fields: [weight("kg")], values: { weight: 70 } }], { weightKg: 69.5 }),
    ]);
    expect(series.map((s) => [s.id, s.source, s.unit, s.points[0]?.value])).toEqual([
      ["vitals:weightKg", "VITALS", "kg", 69.5],
      ["section:NUTRITION:weight:kg", "SECTION", "kg", 70],
    ]);
  });

  test("a record's number is its own series, between the vitals and the sections, never merged with a field of the same key (§11.0)", () => {
    const series = buildTrendSeries([
      { ...visit("1", "2026-01-01T09:00:00Z", [{ code: "OBGYN", fields: [{ key: "fundal_height", label: "Fundal height", type: "number", unit: "cm" }], values: { fundal_height: 20 } }], { weightKg: 70 }),
        records: [{ kind: "obstetric", key: "fundalHeightCm", unit: "cm", value: 21 }] },
    ]);
    expect(series.map((s) => [s.id, s.source, s.points[0]?.value])).toEqual([
      ["vitals:weightKg", "VITALS", 70],
      ["record:obstetric:fundalHeightCm", "RECORD", 21],
      ["section:OBGYN:fundal_height:cm", "SECTION", 20],
    ]);
  });

  test("two doctors' own fields with the same label are separate series, because their keys differ", () => {
    const series = buildTrendSeries([
      visit("1", "2026-01-01T09:00:00Z", [{ code: "GENERAL", fields: [{ key: "own_a1", label: "Score", type: "number" }], values: { own_a1: 3 } }]),
      visit("2", "2026-02-01T09:00:00Z", [{ code: "GENERAL", fields: [{ key: "own_b2", label: "Score", type: "number" }], values: { own_b2: 9 } }]),
    ]);
    expect(series.map((s) => s.id)).toEqual(["section:GENERAL:own_a1:", "section:GENERAL:own_b2:"]);
  });

  test("points run oldest first, whatever order the visits arrive in; only the five named vitals join", () => {
    const series = buildTrendSeries([
      visit("2", "2026-02-01T09:00:00Z", [], { systolic: 130, heightCm: 170, headCircumferenceCm: 40 }),
      visit("1", "2026-01-01T09:00:00Z", [], { systolic: 120, pulseBpm: 80 }),
    ]);
    expect(series.map((s) => [s.id, s.points.map((p) => [p.visitId, p.value])])).toEqual([
      ["vitals:systolic", [["1", 120], ["2", 130]]],
      ["vitals:pulseBpm", [["1", 80]]],
    ]);
  });

  test("only numbers count: text, choices, hidden fields, empty values and non-numbers are left out", () => {
    const series = buildTrendSeries([
      visit("1", "2026-01-01T09:00:00Z", [{
        code: "GENERAL",
        fields: [
          { key: "note", label: "Note", type: "text" }, { key: "gone", label: "Gone", type: "number", hidden: true },
          { key: "blank", label: "Blank", type: "number" }, { key: "word", label: "Word", type: "number" },
        ],
        values: { note: "5", gone: 4, word: "7" },
      }], { systolic: Number.NaN, weightKg: "70" }),
    ]);
    expect(series).toEqual([]);
  });
});
