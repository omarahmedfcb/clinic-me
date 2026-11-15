// CHARTS-DESIGN §5.2–5.4 (V): the schedule file's header is required, due dates are calendar months from birth, an optional row is never
// overdue, and a dose a newer schedule adds is due for a child already recorded, since nothing per child is stored until a doctor saves.
import { dueDate, nextInSeries, parseSchedule, recordRows, SCHEDULE, type EntryState, type Schedule } from "./schedule.ts";

const entry = (doseKey: string, over: Partial<EntryState> = {}): EntryState => ({
  doseKey, kind: doseKey.startsWith("opt:") ? "OPTIONAL" : "COMPULSORY", vaccineName: doseKey, dueOn: null, given: false, givenOn: null, givenAt: null, reason: null,
  nextDoseOn: null, recordedBy: "Dr", recordedAt: "2026-11-14T10:00:00.000Z", ...over,
});

describe("the vaccination schedule file", () => {
  test.each(["source", "publication", "version", "citation"] as const)("a header without its %s is refused", (key) => {
    const header = { ...SCHEDULE.header, [key]: " " };
    expect(() => parseSchedule({ ...SCHEDULE, header })).toThrow(/source, publication, version and citation/);
  });

  test("the committed file names VACSERA's poster and holds the compulsory list as transcribed", () => {
    expect(SCHEDULE.header.source).toBe("VACSERA vaccination schedule poster");
    expect(SCHEDULE.compulsory.map((d) => d.code)).toEqual([
      "HEPB_0", "BCG", "OPV_1", "HEXA_1", "OPV_2", "HEXA_2", "OPV_3", "HEXA_3", "OPV_4", "MMR_1", "OPV_B1", "DPT_B", "MMR_2", "OPV_B2",
    ]);
  });

  test("due dates are calendar months from birth, clamped to the month's end; day 1 is the birth date", () => {
    expect(dueDate("2025-01-31", { months: 1 })).toBe("2025-02-28");
    expect(dueDate("2024-01-31", { months: 1 })).toBe("2024-02-29");
    expect(dueDate("2025-03-15", { months: 18 })).toBe("2026-09-15");
    expect(dueDate("2025-03-15", { days: 0 })).toBe("2025-03-15");
  });

  test("a series' next dose skips other vaccines due the same day", () => {
    expect(nextInSeries(SCHEDULE, "OPV_3")?.code).toBe("OPV_4");
    expect(nextInSeries(SCHEDULE, "HEXA_3")).toBeNull();
    expect(nextInSeries(SCHEDULE, "PCV_3")?.code).toBe("PCV_B");
  });
});

describe("a child's rows", () => {
  const today = "2026-11-14";
  const birth = "2025-09-14";

  test("a compulsory dose not given and due before today is overdue; a given one is not, nor one due later", () => {
    const rows = recordRows(SCHEDULE, birth, [entry("HEPB_0", { given: true, givenOn: birth, givenAt: "THIS_CLINIC" })], today);
    const of = (code: string) => rows.find((row) => row.doseKey === code)!;
    expect(of("HEPB_0").overdue).toBe(false);
    expect(of("BCG").overdue).toBe(true);
    expect(of("DPT_B").overdue).toBe(false);
    expect(of("OPV_1").suggestedNextDoseOn).toBe("2026-01-14");
  });

  test("an edited due date is the one judged, and the latest entry decides", () => {
    const rows = recordRows(SCHEDULE, birth, [entry("BCG", { given: true, givenOn: "2025-10-20", givenAt: "MOH_OFFICE" }), entry("BCG", { dueOn: "2026-12-01" })], today);
    expect(rows.find((row) => row.doseKey === "BCG")).toMatchObject({ overdue: false, dueOn: "2026-12-01", trail: [expect.anything(), expect.anything()] });
  });

  test("an optional row is listed after the schedule and is never overdue", () => {
    const rows = recordRows(SCHEDULE, birth, [entry("opt:PCV_1", { vaccineName: "Pneumococcal (PCV), Dose 1", dueOn: "2025-10-01" })], today);
    expect(rows.at(-1)).toMatchObject({ doseKey: "opt:PCV_1", kind: "OPTIONAL", overdue: false });
  });

  test("a dose a newer schedule version adds is due for a child already recorded", () => {
    const next: Schedule = {
      ...SCHEDULE, header: { ...SCHEDULE.header, version: "eg-next" },
      compulsory: [...SCHEDULE.compulsory, { code: "NEW_1", series: "NEW", abbr: "NEW", nameEn: "New", nameAr: "جديد", doseEn: "Dose 1", doseAr: "الأولى", at: { months: 6 } }],
    };
    const recorded = [entry("HEPB_0", { given: true, givenOn: birth, givenAt: "THIS_CLINIC" })];
    expect(recordRows(SCHEDULE, birth, recorded, today).some((row) => row.doseKey === "NEW_1")).toBe(false);
    expect(recordRows(parseSchedule(next), birth, recorded, today).find((row) => row.doseKey === "NEW_1")).toMatchObject({ dueOn: "2026-03-14", overdue: true });
  });
});
