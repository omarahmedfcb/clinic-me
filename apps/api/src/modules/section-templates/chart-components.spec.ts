import { chartValueFits, isChartComponent, isEmptyChartValue, TEETH, TOOTH_CONDITIONS } from "./chart-components.ts";

const chart = (teeth: Record<string, unknown>, dentition = "PERMANENT") => ({ dentition, teeth });

describe("chart components (CHARTS-DESIGN §3–4)", () => {
  test("FDI: 32 permanent teeth, 20 primary, mixed is both", () => {
    expect([TEETH.PERMANENT.length, TEETH.PRIMARY.length, TEETH.MIXED.length]).toEqual([32, 20, 52]);
    expect([TEETH.PERMANENT[0], TEETH.PERMANENT[31], TEETH.PRIMARY[0], TEETH.PRIMARY[19]]).toEqual(["11", "48", "51", "85"]);
  });

  test("the tooth-level list carries Retained root (ruled 2026-11-12)", () => {
    expect(TOOTH_CONDITIONS).toContain("RETAINED_ROOT");
  });

  test("an odontogram with tooth and surface conditions and a note is accepted, the note as typed", () => {
    expect(chartValueFits("odontogram", chart({ "16": { tooth: ["CROWN"], surfaces: { M: ["CARIES"], O: ["FILLED", "FRACTURED"] }, note: "  sensitive " } }))).toBe(true);
    expect(chartValueFits("odontogram", chart({ "55": { tooth: ["MOBILE"] }, "16": { tooth: ["SOUND"] } }, "MIXED"))).toBe(true);
  });

  test.each([
    ["a tooth outside FDI", chart({ "19": { tooth: ["MISSING"] } })],
    ["a primary tooth in a permanent chart", chart({ "55": { tooth: ["MISSING"] } })],
    ["a permanent tooth in a primary chart", chart({ "16": { tooth: ["MISSING"] } }, "PRIMARY")],
    ["an unknown dentition", chart({}, "ADULT")],
    ["an unknown tooth condition", chart({ "16": { tooth: ["DECAYED"] } })],
    ["a surface condition at tooth level", chart({ "16": { tooth: ["CARIES"] } })],
    ["an unknown surface", chart({ "16": { surfaces: { X: ["CARIES"] } } })],
    ["a tooth condition on a surface", chart({ "16": { surfaces: { M: ["CROWN"] } } })],
    ["a repeated condition", chart({ "16": { tooth: ["CROWN", "CROWN"] } })],
    ["an empty condition list", chart({ "16": { tooth: [] } })],
    ["a tooth with nothing recorded", chart({ "16": {} })],
    ["an extra property", { ...chart({}), extra: 1 }],
    ["a note over 200 characters", chart({ "16": { note: "x".repeat(201) } })],
    ["a string", "16 crown"],
  ])("refused: %s", (_name, value) => {
    expect(chartValueFits("odontogram", value)).toBe(false);
  });

  test("a growth chart holds no value: it reads the visit's vitals", () => {
    expect(chartValueFits("growth", {})).toBe(false);
    expect(chartValueFits("growth", { weight: 10 })).toBe(false);
  });

  test("an odontogram with no teeth is blank", () => {
    expect(isEmptyChartValue(chart({}))).toBe(true);
    expect(isEmptyChartValue(chart({ "16": { tooth: ["SOUND"] } }))).toBe(false);
  });

  test("a chosen primary or mixed dentition is recorded even with no teeth, since a plan item is checked against it (D2)", () => {
    expect(isEmptyChartValue(chart({}, "MIXED"))).toBe(false);
    expect(isEmptyChartValue(chart({}, "PRIMARY"))).toBe(false);
  });

  test("only listed components and versions exist", () => {
    expect(isChartComponent("odontogram", 1)).toBe(true);
    expect(isChartComponent("odontogram", 2)).toBe(false);
    expect(isChartComponent("bodymap", 1)).toBe(false);
    expect(isChartComponent("toString", 1)).toBe(false);
  });
});
