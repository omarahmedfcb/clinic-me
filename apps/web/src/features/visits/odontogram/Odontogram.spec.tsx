// The drawn chart (#286 review): a picked tooth is shown by a thicker primary-colour outline, and a tooth's marks sit inside its crown.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Odontogram } from "./Odontogram.tsx";
import { SectionRows } from "../SectionRows.tsx";

const outlineOf = (tooth: string) => screen.getByTestId(`tooth-${tooth}`).querySelector("path[data-part='outline']")!;

const lineWidth = (el: Element) => Number(Array.from(el.attributes).find((a) => a.name.endsWith("width"))?.value);

afterEach(cleanup);

describe("the drawn odontogram", () => {
  test("picking a tooth outlines it thicker in the primary colour, and only that tooth", () => {
    render(<Odontogram value={{ dentition: "PERMANENT", teeth: {} }} onChange={vi.fn()} />);
    expect(outlineOf("16").getAttribute("stroke")).toBe("var(--color-ink)");
    fireEvent.click(screen.getByTestId("tooth-16"));
    expect(outlineOf("16").getAttribute("stroke")).toBe("var(--color-primary)");
    expect(lineWidth(outlineOf("16"))).toBeGreaterThan(lineWidth(outlineOf("17")));
    expect(outlineOf("17").getAttribute("stroke")).toBe("var(--color-ink)");
  });

  test("a tooth's mark is written at its crown's centre, with its number beside it", () => {
    render(<Odontogram value={{ dentition: "MIXED", teeth: { "85": { tooth: ["RETAINED_ROOT", "EXTRACTION_INDICATED"] } } }} />);
    const texts = Array.from(screen.getByTestId("tooth-85").querySelectorAll("text"));
    const mark = texts.find((t) => t.textContent === "RR+")!;
    const crown = screen.getByTestId("tooth-85").querySelector("g[transform]")!.getAttribute("transform")!;
    expect(crown.endsWith(`${mark.getAttribute("x")} ${mark.getAttribute("y")})`)).toBe(true);
    expect(texts.map((t) => t.textContent)).toContain("85");
  });
});

describe("the chart's layout (D2 review)", () => {
  test("at the wide breakpoint the tooth panel opens beside the chart, after it, never inside it", () => {
    render(<Odontogram value={{ dentition: "PERMANENT", teeth: {} }} onChange={vi.fn()} />);
    fireEvent.click(screen.getByTestId("tooth-16"));
    const panelColumn = screen.getByTestId("tooth-panel-16").parentElement as HTMLElement;
    const layout = panelColumn.parentElement as HTMLElement;
    const chartColumn = screen.getByTestId("odontogram-chart-column");
    expect(panelColumn.getAttribute("data-testid")).toBe("odontogram-panel-column");
    expect(layout.className.split(" ")).toEqual(expect.arrayContaining(["flex-col", "lg:flex-row"]));
    expect(Array.from(layout.children)).toEqual([chartColumn, panelColumn]);
    expect(chartColumn.className).toContain("max-w-[480px]");
    expect(chartColumn.contains(screen.getByTestId("tooth-panel-16"))).toBe(false);
  });

  test("the chart folds to a one-line summary and opens again, without storing anything", () => {
    const onChange = vi.fn();
    render(<Odontogram value={{ dentition: "MIXED", teeth: { "55": { tooth: ["MISSING"] } } }} onChange={onChange} plan={[{ tooth: "85", status: "PLANNED" }]} />);
    fireEvent.click(screen.getByTestId("odontogram-collapse"));
    expect(screen.getByTestId("odontogram-summary").textContent).toBe("Mixed dentition · 1 teeth recorded · 1 planned");
    expect(screen.queryByTestId("tooth-16")).toBeNull();
    fireEvent.click(screen.getByTestId("odontogram-expand"));
    expect(screen.getByTestId("tooth-16")).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  test("printed, the chart takes a third of the width beside its findings, which are the primary content", () => {
    render(<SectionRows sections={[{ id: "s", code: "DENTISTRY", basedOnVersion: 2, revision: 0, values: { dental_chart: { dentition: "PERMANENT", teeth: { "16": { tooth: ["CROWN"] } } } },
      fields: [{ key: "dental_chart", label: "Dental chart", type: "chart", component: "odontogram", componentVersion: 1, source: "default" }] }]} />);
    const record = screen.getByTestId("section-chart-record-dental_chart");
    const [chart, findings] = Array.from(record.children) as HTMLElement[];
    expect(record.className.split(" ")).toEqual(expect.arrayContaining(["flex", "break-inside-avoid"]));
    expect(chart?.className).toContain("w-1/3");
    expect(chart?.querySelector("[data-testid='printed-chart-dental_chart']")).not.toBeNull();
    expect(findings?.tagName).toBe("UL");
    expect(findings?.textContent).toContain("16 — Crown");
  });
});

describe("the chart's size (D2 review, 2026-11-14)", () => {
  test("read-only, the chart is at most 360 px; recording, its column is at most 480 px", () => {
    render(<Odontogram value={{ dentition: "PERMANENT", teeth: {} }} testId="past" />);
    expect((screen.getByTestId("past").querySelector("svg[role='img']") as SVGElement).style.maxWidth).toBe("360px");
    cleanup();
    render(<Odontogram value={{ dentition: "PERMANENT", teeth: {} }} onChange={vi.fn()} />);
    expect(screen.getByTestId("odontogram-chart-column").className).toContain("max-w-[480px]");
  });
});
