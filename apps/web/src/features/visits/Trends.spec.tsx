// CHARTS-DESIGN §6 (T): the trends panel. Every series drawn under its own title, the last 12 visits by default and all on request,
// one point shown as a value, the current visit marked, and a failed read said as such rather than as an empty history.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { TrendsPanel } from "./TrendsPanel.tsx";
import { TREND_TYPE } from "./TrendChart.tsx";
import { CHART_STROKE } from "../../design-system/chart-stroke.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const point = (n: number, value: number) => ({ visitId: `v${n}`, appointmentId: `a${n}`, at: new Date(Date.UTC(2026, 0, n, 9)).toISOString(), value });
const series = (id: string, source: "VITALS" | "SECTION", key: string, unit: string | null, points: ReturnType<typeof point>[], label: string | null = null) =>
  ({ id, source, code: source === "SECTION" ? "INTERNAL_MEDICINE" : null, key, unit, label, points });

function renderPanel(answer: () => Response, currentVisitId?: string) {
  const authFetch = vi.fn(async () => answer());
  render(<LocaleProvider><TrendsPanel authFetch={authFetch} appointmentId="a1" currentVisitId={currentVisitId} /></LocaleProvider>);
  return authFetch;
}

afterEach(cleanup);

describe("the trends panel (T)", () => {
  test("each series under its own title and unit: a vital by its Arabic name, a section field by its label", async () => {
    const authFetch = renderPanel(() => json({ series: [
      series("vitals:weightKg", "VITALS", "weightKg", "kg", [point(1, 70), point(2, 71.5)]),
      series("section:INTERNAL_MEDICINE:bmi:", "SECTION", "bmi", null, [point(1, 24.1), point(2, 24.6)], "BMI"),
    ] }), "v2");
    const weight = await screen.findByTestId("trend-vitals:weightKg");
    expect(weight.querySelector("figcaption")?.textContent).toBe("الوزن(kg)71.5 kg");
    expect(screen.getByTestId("trend-section:INTERNAL_MEDICINE:bmi:").querySelector("figcaption")?.textContent).toBe("BMI24.6");
    expect(authFetch).toHaveBeenCalledWith("/api/appointments/a1/trends");
    const marked = screen.getAllByTestId("trend-vitals:weightKg-point").filter((dot) => dot.getAttribute("data-current") === "true");
    expect(marked).toHaveLength(1);
    expect(marked[0]!.getAttribute("aria-label")).toContain("هذه الزيارة");
  });

  test("ruled 2026-11-21: a record series shows its title, never records.series.<key>; the type is a step down; the axis date reads in order", async () => {
    renderPanel(() => json({ series: [
      { id: "record:hearing:ptaRight", source: "RECORD", code: "hearing", key: "ptaRight", unit: "dB HL", label: null, points: [point(1, 20), point(2, 25)] },
    ] }));
    const chart = await screen.findByTestId("trend-record:hearing:ptaRight");
    const title = screen.getByTestId("trend-record:hearing:ptaRight-title");
    expect(title.textContent).toContain("متوسط السمع، الأذن اليمنى");
    expect(chart.textContent).not.toContain("records.series");
    expect(title.className).toContain(TREND_TYPE.title);
    expect(screen.getAllByTestId("trend-record:hearing:ptaRight-axis").every((label) => label.getAttribute("class")?.includes(TREND_TYPE.axis))).toBe(true);
    expect(screen.getByTestId("trend-record:hearing:ptaRight-value").getAttribute("class")).toContain(TREND_TYPE.value);
    const dates = screen.getAllByTestId("trend-record:hearing:ptaRight-axis").slice(2).map((label) => label.textContent ?? "");
    expect(dates.every((text) => text.startsWith("⁧") && text.endsWith("⁩"))).toBe(true);
  });

  test("ruled 2026-11-26: the line, its markers and the axis take the chart token's strokes, thinner than before", async () => {
    renderPanel(() => json({ series: [series("vitals:weightKg", "VITALS", "weightKg", "kg", [point(1, 70), point(2, 71.5)])] }));
    const chart = await screen.findByTestId("trend-vitals:weightKg");
    expect(chart.querySelector("polyline")?.getAttribute("stroke-width")).toBe(String(CHART_STROKE.line));
    for (const dot of screen.getAllByTestId("trend-vitals:weightKg-point")) expect(dot.getAttribute("stroke-width")).toBe(String(CHART_STROKE.marker));
    expect(chart.querySelector("line")?.getAttribute("stroke-width")).toBe(String(CHART_STROKE.axis));
    expect([CHART_STROKE.line < 2, CHART_STROKE.marker < 2, CHART_STROKE.axis < 1]).toEqual([true, true, true]);
  });

  test("the last 12 visits by default, every visit on request", async () => {
    renderPanel(() => json({ series: [series("vitals:pulseBpm", "VITALS", "pulseBpm", "bpm", Array.from({ length: 14 }, (_, i) => point(i + 1, 70 + i)))] }));
    await screen.findByTestId("trend-vitals:pulseBpm");
    expect(screen.getAllByTestId("trend-vitals:pulseBpm-point")).toHaveLength(12);
    fireEvent.click(screen.getByTestId("trends-window"));
    expect(screen.getAllByTestId("trend-vitals:pulseBpm-point")).toHaveLength(14);
  });

  test("one point is shown as a value, not a line; the values table lists every point", async () => {
    renderPanel(() => json({ series: [series("vitals:systolic", "VITALS", "systolic", "mmHg", [point(3, 130)])] }));
    expect((await screen.findByTestId("trend-vitals:systolic-one")).textContent).toContain("قيمة واحدة حتى الآن");
    expect(screen.getByTestId("trend-vitals:systolic").querySelector("svg")).toBeNull();
    fireEvent.click(screen.getByTestId("trend-vitals:systolic-table-toggle"));
    expect(screen.getByTestId("trend-vitals:systolic-table").textContent).toContain("130 mmHg");
  });

  test("a read that failed says so, and an empty history says something else", async () => {
    renderPanel(() => json({ code: "NOT_PRESENT", params: {} }, 409));
    expect((await screen.findByTestId("trends-failed")).textContent).toBe("تعذّر تحميل تطوّر القياسات");
    cleanup();
    renderPanel(() => json({ series: [] }));
    expect((await screen.findByTestId("trends-empty")).textContent).toBe("لا توجد أرقام مسجّلة في الزيارات المكتملة بعد.");
  });

  test("hovering snaps to the nearest visit and says its date and value", async () => {
    renderPanel(() => json({ series: [series("vitals:weightKg", "VITALS", "weightKg", "kg", [point(1, 70), point(2, 72)])] }));
    const dots = await screen.findAllByTestId("trend-vitals:weightKg-point");
    fireEvent.focus(dots[1]!);
    expect(screen.getByTestId("trend-vitals:weightKg-tooltip").textContent).toContain("72 kg");
  });
});
