import { isEmptySection, snapshotOf, validateSectionValues } from "./section-values.ts";
import type { CopyField } from "./section-fields.ts";

const SNAPSHOT: CopyField[] = [
  { key: "weight", label: "Weight", type: "number", unit: "kg", min: 0, max: 200, source: "default", hidden: false },
  { key: "feeding", label: "Feeding", type: "choice", choices: ["Breast", "Formula"], source: "default", hidden: false },
  { key: "itch", label: "Itch", type: "yesno", source: "default", hidden: false },
  { key: "lmp", label: "LMP", type: "date", source: "default", hidden: false },
  { key: "note", label: "Note", type: "text", source: "own", hidden: false },
  { key: "photos", label: "Photos", type: "yesno", source: "default", hidden: true },
];

describe("a specialty section's values, checked against its own snapshot (F3)", () => {
  test("a key the snapshot does not have, or hides, is refused by name", () => {
    expect(validateSectionValues(SNAPSHOT, { own_later: "x" })).toEqual({ ok: false, code: "UNKNOWN_SECTION_FIELD", name: "own_later" });
    expect(validateSectionValues(SNAPSHOT, { photos: true })).toEqual({ ok: false, code: "UNKNOWN_SECTION_FIELD", name: "photos" });
  });

  test.each([
    ["weight", "12"], ["weight", 250], ["weight", Number.NaN], ["feeding", "Mixed"], ["itch", "yes"],
    ["lmp", "2026-02-30"], ["lmp", "30/01/2026"], ["note", "x".repeat(201)], ["note", 5],
  ])("%s = %p is the wrong kind", (key, value) => {
    expect(validateSectionValues(SNAPSHOT, { [key]: value })).toEqual({ ok: false, code: "SECTION_VALUE_INVALID", name: key });
  });

  test("text is kept as typed, and a blank or null value clears its field", () => {
    expect(validateSectionValues(SNAPSHOT, { note: "  as typed  ", weight: 0, itch: false, feeding: " ", lmp: null }))
      .toEqual({ ok: true, values: { note: "  as typed  ", weight: 0, itch: false } });
  });

  test("a chart field takes its component's value; an odontogram with no teeth clears it; a growth chart takes none", () => {
    const charts: CopyField[] = [
      { key: "dental_chart", label: "Dental chart", type: "chart", component: "odontogram", componentVersion: 1, source: "default", hidden: false },
      { key: "growth_chart", label: "Growth chart", type: "chart", component: "growth", componentVersion: 1, source: "default", hidden: false },
    ];
    const recorded = { dentition: "PERMANENT", teeth: { "16": { tooth: ["CROWN"] } } };
    expect(validateSectionValues(charts, { dental_chart: recorded })).toEqual({ ok: true, values: { dental_chart: recorded } });
    expect(validateSectionValues(charts, { dental_chart: { dentition: "PERMANENT", teeth: {} } })).toEqual({ ok: true, values: {} });
    expect(validateSectionValues(charts, { dental_chart: "16 crown" })).toEqual({ ok: false, code: "SECTION_VALUE_INVALID", name: "dental_chart" });
    expect(validateSectionValues(charts, { growth_chart: { weight: 10 } })).toEqual({ ok: false, code: "SECTION_VALUE_INVALID", name: "growth_chart" });
  });

  test("a section with no values is empty content", () => {
    expect(isEmptySection({})).toBe(true);
    expect(isEmptySection({ itch: false })).toBe(false);
  });

  test("the snapshot is the doctor's copy when there is one, else the latest default with nothing hidden", () => {
    const latest = { version: 2, fields: [{ key: "a", label: "A", type: "text" }] };
    expect(snapshotOf(null, latest)).toEqual({ basedOnVersion: 2, fields: [{ key: "a", label: "A", type: "text", source: "default", hidden: false }] });
    expect(snapshotOf({ basedOnVersion: 1, fields: SNAPSHOT }, latest)).toEqual({ basedOnVersion: 1, fields: SNAPSHOT });
  });
});
