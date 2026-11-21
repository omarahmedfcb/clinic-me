// CHARTS-DESIGN §14: the chart's geometry pinned (one octave = 20 dB), ASHA's symbols per ear, PTA as the API computes it, the sheet that
// prints nothing when empty, and the audiogram beside the ENT findings on the report.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SectionRows } from "../visits/SectionRows.tsx";
import { Audiogram } from "./Audiogram.tsx";
import { UNIT, xOf, yOf } from "./audiogram-geometry.ts";
import type { HearingRow } from "./hearing-api.ts";
import { EMPTY_AUDIOGRAM, pta, ptaText, type Audiogram as Value } from "./hearing-rules.ts";
import { HearingReport } from "./HearingSheet.tsx";

const cell = (db: number, extra: Partial<{ masked: boolean; noResponse: boolean }> = {}) => ({ db, masked: false, noResponse: false, ...extra });
const audiogram: Value = {
  right: { air: { 250: cell(10), 500: cell(10), 1000: cell(15), 2000: cell(15), 4000: cell(20), 8000: cell(25) }, bone: { 1000: cell(10) } }, // rtl-allow-physical: anatomical ears
  left: { air: { 250: cell(15), 500: cell(20, { masked: true }), 1000: cell(25), 2000: cell(40), 4000: cell(60), 8000: cell(110, { noResponse: true }) }, bone: { 2000: cell(35, { masked: true }) } }, // rtl-allow-physical: anatomical ears
};
const row = (value: Value): HearingRow => ({
  visitId: "v1", appointmentId: "a1", date: "2026-11-19", draft: false, trail: [],
  current: { audiogram: value, ptaRight: pta(value.right), ptaLeft: pta(value.left), reason: null, recordedBy: "د. أيمن", recordedAt: "" },
});

afterEach(cleanup);

describe("the audiogram's geometry (ASHA 1990)", () => {
  test("one octave is exactly as wide as 20 dB is tall", () => {
    expect(xOf(500) - xOf(250)).toBeCloseTo(UNIT);
    expect(yOf(20) - yOf(0)).toBeCloseTo(UNIT);
    expect(xOf(500) - xOf(250)).toBeCloseTo(yOf(20) - yOf(0));
  });

  test("frequency runs on a log axis left to right, and dB HL increases downward", () => {
    expect(xOf(1000) - xOf(500)).toBeCloseTo(xOf(8000) - xOf(4000));
    expect(xOf(8000)).toBeGreaterThan(xOf(250));
    expect(yOf(120)).toBeGreaterThan(yOf(-10));
  });
});

describe("the symbols", () => {
  test("right air O, left air X, masked left air a square, masked left bone ], and a no-response arrow on the left ear's 8 kHz", () => {
    const { container } = render(<Audiogram value={audiogram} />);
    expect(screen.getAllByTestId("audiogram-right-air-point")[0]!.querySelector("circle")).not.toBeNull();
    expect(screen.getAllByTestId("audiogram-left-air-point")[0]!.querySelector("path")).not.toBeNull();
    expect(screen.getByTestId("audiogram-left-air-masked-point").querySelector("rect")).not.toBeNull();
    expect(screen.getByTestId("audiogram-left-bone-masked-point")).toBeTruthy();
    expect(screen.getByTestId("audiogram-left-air-nr")).toBeTruthy();
    expect(container.querySelectorAll("[data-testid$='-nr']")).toHaveLength(1);
  });

  test("bone sits beside the frequency line, the right ear's on the left of it", () => {
    render(<Audiogram value={audiogram} />);
    const bone = screen.getByTestId("audiogram-right-bone-point").querySelector("path")!.getAttribute("d")!;
    expect(Number(bone.match(/^M([\d.]+)/)![1])).toBeLessThan(xOf(1000));
  });

  test("the air line skips a no-response point", () => {
    render(<Audiogram value={audiogram} />);
    expect(screen.getByTestId("audiogram-left-air-line").getAttribute("points")!.split(" ")).toHaveLength(5);
  });
});

describe("PTA (WHO, 4 frequencies), as the API's unit test pins it", () => {
  test("the four-frequency mean, and none naming each missing frequency", () => {
    expect(pta({ air: { 250: cell(0), 500: cell(10), 1000: cell(15), 2000: cell(25), 4000: cell(45), 8000: cell(70) }, bone: {} })).toEqual({ value: 23.8, missing: [] });
    expect(pta({ air: { 500: cell(10), 1000: cell(15, { noResponse: true }), 2000: cell(25) }, bone: {} })).toEqual({ value: null, missing: [1000, 4000] });
    expect(ptaText("Left PTA", { value: null, missing: [4000] })).toBe("Left PTA: no PTA, 4000 Hz not measured");
  });
});

describe("the hearing sheet", () => {
  test("it prints the chart, the threshold table with M and NR marks, and PTA per ear", () => {
    render(<HearingReport row={row(audiogram)} patientName="منى" clinic={null} logo={null} />);
    expect(screen.getByTestId("hearing-sheet-chart")).toBeTruthy();
    expect(screen.getByTestId("hearing-sheet-table").textContent).toContain("110 NR");
    expect(screen.getByTestId("hearing-sheet-table").textContent).toContain("20 M");
    expect(screen.getByTestId("hearing-sheet-pta").textContent).toContain("Right PTA (WHO, 4 frequencies): 15 dB HL");
    expect(screen.getByTestId("hearing-sheet-pta").textContent).toContain("Left PTA (WHO, 4 frequencies): 36.3 dB HL");
    expect(screen.getByTestId("hearing-sheet").getAttribute("data-empty")).toBeNull();
  });

  test("an empty audiogram is an empty sheet, so it never prints", () => {
    render(<HearingReport row={row(EMPTY_AUDIOGRAM)} patientName="منى" clinic={null} logo={null} />);
    expect(screen.getByTestId("hearing-sheet").getAttribute("data-empty")).toBe("true");
    expect(screen.queryByTestId("hearing-sheet-table")).toBeNull();
  });
});

describe("the visit report", () => {
  const section = (code: string) => ({ id: `s-${code}`, code, fields: [{ key: "ear_findings", label: "Ear findings", type: "long" }], values: { ear_findings: "Wax right" } }) as never;

  test("the audiogram prints beside the ENT section's findings, with PTA per ear under it", () => {
    render(<SectionRows sections={[section("ENT")]} hearing={row(audiogram).current} />);
    const placed = screen.getByTestId("report-audiogram");
    expect(screen.getByTestId("section-rows-ENT").contains(placed)).toBe(true);
    expect(placed.textContent).toContain("R PTA (WHO, 4f): 15 dB HL");
  });

  test("ruled 2026-11-20: the report's audiogram is 48 mm high, within the 47 mm width cap", () => {
    render(<SectionRows sections={[section("ENT")]} hearing={row(audiogram).current} />);
    const height = parseFloat((screen.getByTestId("report-audiogram-chart") as unknown as SVGElement).style.height);
    expect(Math.round(height)).toBe(48);
    expect(parseFloat(screen.getByTestId("report-audiogram").style.width)).toBeLessThanOrEqual(47);
  });

  test("no ENT section, no audiogram on the report", () => {
    render(<SectionRows sections={[section("DERMATOLOGY")]} hearing={row(audiogram).current} />);
    expect(screen.queryByTestId("report-audiogram")).toBeNull();
  });
});
