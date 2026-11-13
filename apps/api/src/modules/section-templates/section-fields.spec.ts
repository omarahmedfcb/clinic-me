import { adoptCopy, applyEdit, copyOfDefaults, MAX_OWN_FIELDS, ownLabelIsLatin, type CopyField, type FieldDefinition } from "./section-fields.ts";

const TEMPLATE: FieldDefinition[] = [
  { key: "lesion_site", label: "Lesion site", type: "text" },
  { key: "itch", label: "Itch", type: "yesno" },
];
let counter = 0;
const newKey = () => `own_${++counter}`;

describe("a doctor's edit to their own copy (TEMPLATES-DESIGN §5)", () => {
  test("hides and reorders default fields, and adds their own", () => {
    const outcome = applyEdit(TEMPLATE, [{ key: "itch", hidden: true }, { label: "Scalp involved", type: "yesno" }, { key: "lesion_site" }], newKey);
    expect(outcome).toEqual({
      ok: true,
      fields: [
        { key: "itch", label: "Itch", type: "yesno", source: "default", hidden: true },
        { key: "own_1", label: "Scalp involved", type: "yesno", source: "own", hidden: false },
        { key: "lesion_site", label: "Lesion site", type: "text", source: "default", hidden: false },
      ],
    });
  });

  test("renaming a default field is refused, naming it", () => {
    expect(applyEdit(TEMPLATE, [{ key: "lesion_site", label: "Site" }, { key: "itch" }], newKey)).toEqual({
      ok: false,
      code: "DEFAULT_FIELD_FIXED",
      name: "lesion_site",
    });
  });

  test("changing a default field's type is refused", () => {
    expect(applyEdit(TEMPLATE, [{ key: "lesion_site" }, { key: "itch", type: "text" }], newKey)).toMatchObject({ code: "DEFAULT_FIELD_FIXED", name: "itch" });
  });

  test("leaving a default field out is refused: it can be hidden, not removed", () => {
    expect(applyEdit(TEMPLATE, [{ key: "itch" }], newKey)).toMatchObject({ code: "DEFAULT_FIELD_FIXED", name: "lesion_site" });
  });

  test("resending a default field's own label unchanged is accepted", () => {
    expect(applyEdit(TEMPLATE, [{ key: "lesion_site", label: "Lesion site", type: "text" }, { key: "itch" }], newKey).ok).toBe(true);
  });

  test("an own field needs a label and a type, and a choice needs two choices", () => {
    const defaults = [{ key: "lesion_site" }, { key: "itch" }];
    expect(applyEdit(TEMPLATE, [...defaults, { label: "No type" }], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
    expect(applyEdit(TEMPLATE, [...defaults, { label: "One", type: "choice", choices: ["a"] }], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
    expect(applyEdit(TEMPLATE, [...defaults, { label: "Units on text", type: "text", unit: "cm" }], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
  });

  test("an own field may not take a key outside own_, nor repeat one", () => {
    const defaults = [{ key: "lesion_site" }, { key: "itch" }];
    expect(applyEdit(TEMPLATE, [...defaults, { key: "invented", label: "X", type: "text" }], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
    expect(applyEdit(TEMPLATE, [...defaults, { key: "itch" }], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
  });

  test(`at most ${MAX_OWN_FIELDS} own fields`, () => {
    const own = Array.from({ length: MAX_OWN_FIELDS + 1 }, (_, index) => ({ label: `Own ${index}`, type: "text" as const }));
    expect(applyEdit(TEMPLATE, [{ key: "lesion_site" }, { key: "itch" }, ...own], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
  });

  test("an own label is Latin letters, digits and spaces; a default's punctuated label is left to its version", () => {
    expect(ownLabelIsLatin("Scalp involved 2", undefined)).toBe(true);
    expect(ownLabelIsLatin("Scalp-involved", "own_1")).toBe(false);
    expect(ownLabelIsLatin("Café", undefined)).toBe(false);
    expect(ownLabelIsLatin("Length/height", "height")).toBe(true);
  });

  test("the first copy is the defaults, all shown", () => {
    expect(copyOfDefaults(TEMPLATE).map((field) => [field.key, field.source, field.hidden])).toEqual([
      ["lesion_site", "default", false],
      ["itch", "default", false],
    ]);
  });

  test("an own field can never be a chart (CHARTS-DESIGN Q2)", () => {
    expect(applyEdit(TEMPLATE, [{ key: "lesion_site" }, { key: "itch" }, { label: "My chart", type: "chart" }], newKey)).toEqual({ ok: false, code: "INVALID_FIELD" });
  });
});

describe("adopting a newer default version (CHARTS-DESIGN §3)", () => {
  const V1: FieldDefinition[] = [
    { key: "weight", label: "Weight", type: "number", unit: "kg" },
    { key: "feeding", label: "Feeding", type: "text" },
    { key: "informant", label: "Informant", type: "text" },
  ];
  const V2: FieldDefinition[] = [
    { key: "growth_chart", label: "Growth chart", type: "chart", component: "growth", componentVersion: 1 },
    { key: "feeding", label: "Feeding", type: "text" },
    { key: "informant", label: "Informant", type: "text" },
  ];
  const own: CopyField = { key: "own_1", label: "Sleep", type: "text", source: "own", hidden: false };

  test("keeps the doctor's order, hides and own fields, drops a removed default, and adds a new one at its place", () => {
    const copy: CopyField[] = [
      { ...(V1[2] as FieldDefinition), source: "default", hidden: false },
      own,
      { ...(V1[1] as FieldDefinition), source: "default", hidden: true },
      { ...(V1[0] as FieldDefinition), source: "default", hidden: false },
    ];
    expect(adoptCopy(copy, V2).map((field) => [field.key, field.source, field.hidden])).toEqual([
      ["growth_chart", "default", false],
      ["informant", "default", false],
      ["own_1", "own", false],
      ["feeding", "default", true],
    ]);
  });

  test("a default field takes the new version's definition", () => {
    const changed: FieldDefinition[] = [{ key: "feeding", label: "Feeding", type: "choice", choices: ["Breast", "Formula"] }];
    expect(adoptCopy([{ ...(V1[1] as FieldDefinition), source: "default", hidden: true }], changed)).toEqual([
      { key: "feeding", label: "Feeding", type: "choice", choices: ["Breast", "Formula"], source: "default", hidden: true },
    ]);
  });
});
