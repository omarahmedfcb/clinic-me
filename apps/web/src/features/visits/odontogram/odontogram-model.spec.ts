import { describe, expect, test } from "vitest";
import {
  canSwitchTo, emptyChart, findingLines, rowsFor, setNote, surfaceLabel, teethOf, toggleSurfaceCondition, toggleToothCondition,
} from "./odontogram-model.ts";

describe("the odontogram model (CHARTS-DESIGN §4.1–4.3)", () => {
  test("FDI rows as the dentist faces the patient: 18 to 28 above, 48 to 38 below; mixed puts the primary arches inside", () => {
    expect(rowsFor("PERMANENT").map((row) => [row[0], row[7], row[8], row[15]])).toEqual([["18", "11", "21", "28"], ["48", "41", "31", "38"]]);
    expect(rowsFor("PRIMARY").map((row) => [row[0], row[9]])).toEqual([["55", "65"], ["85", "75"]]);
    expect(rowsFor("MIXED").map((row) => row.length)).toEqual([16, 10, 10, 16]);
    expect([teethOf("PERMANENT").length, teethOf("PRIMARY").length, teethOf("MIXED").length]).toEqual([32, 20, 52]);
  });

  test("a surface takes its name on that tooth: incisal and facial at the front, palatal on the upper arch", () => {
    expect([surfaceLabel("16", "O"), surfaceLabel("11", "O"), surfaceLabel("53", "O")]).toEqual(["O", "I", "I"]);
    expect([surfaceLabel("16", "B"), surfaceLabel("42", "B")]).toEqual(["B", "F"]);
    expect([surfaceLabel("26", "L"), surfaceLabel("36", "L"), surfaceLabel("64", "L")]).toEqual(["P", "L", "P"]);
  });

  test("toggling a condition twice leaves the tooth unrecorded, not recorded as empty", () => {
    const once = toggleToothCondition(emptyChart(), "16", "CROWN");
    expect(once.teeth).toEqual({ "16": { tooth: ["CROWN"] } });
    expect(toggleToothCondition(once, "16", "CROWN").teeth).toEqual({});
    const surface = toggleSurfaceCondition(emptyChart(), "16", "M", "CARIES");
    expect(toggleSurfaceCondition(surface, "16", "M", "CARIES").teeth).toEqual({});
    expect(setNote(setNote(emptyChart(), "16", "  as typed "), "16", "").teeth).toEqual({});
    expect(setNote(emptyChart(), "16", "  as typed ").teeth).toEqual({ "16": { note: "  as typed " } });
  });

  test("a dentition that would drop a recorded tooth cannot be chosen", () => {
    const mixed = toggleToothCondition(emptyChart("MIXED"), "55", "RETAINED_ROOT");
    expect([canSwitchTo(mixed, "PERMANENT"), canSwitchTo(mixed, "PRIMARY"), canSwitchTo(mixed, "MIXED")]).toEqual([false, true, true]);
  });

  test("one findings line per recorded tooth, in FDI order, surfaces by their name on that tooth", () => {
    let chart = toggleToothCondition(emptyChart("MIXED"), "55", "RETAINED_ROOT");
    chart = toggleSurfaceCondition(chart, "11", "O", "FRACTURED");
    chart = toggleSurfaceCondition(toggleToothCondition(chart, "16", "CROWN"), "16", "L", "CARIES");
    chart = setNote(chart, "16", "sensitive");
    expect(findingLines(chart)).toEqual(["11 — I: Fractured", "16 — Crown; P: Caries; Note: sensitive", "55 — Retained root"]);
  });
});
