// EXPENSES-DESIGN §7.9: the pie draws one slice per category that holds spending, largest first, coloured from the chart tokens, and
// its legend names each category and its share; it draws what the report says, so it follows the range and the branch with it.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ExpensePie, slicePath } from "./ExpensePie.tsx";
import type { ProfitAndLoss } from "./expenses-api.ts";
import { CHART_STROKE } from "../../design-system/chart-stroke.ts";

const report = (categories: ProfitAndLoss["categories"]): ProfitAndLoss => ({
  from: "2026-10-01", to: "2026-10-31", currency: "EGP", scope: "clinic", branchName: null, incomeMinor: 0, refundsMinor: 0,
  expensesMinor: categories.reduce((total, row) => total + row.amountMinor, 0), netMinor: 0, categories,
});
const line = (categoryId: string, key: ProfitAndLoss["categories"][number]["key"], nameAr: string, amountMinor: number, sharePercent: number) =>
  ({ categoryId, key, nameAr, amountMinor, count: 1, sharePercent });
const draw = (value: ProfitAndLoss) => render(<LocaleProvider><ExpensePie report={value} /></LocaleProvider>);

afterEach(cleanup);

describe("the expense pie", () => {
  test("one slice per category with spending, largest first, legend naming each with its share, colours from the chart tokens", () => {
    draw(report([line("a", "RENT", "إيجار", 1_500_000, 60), line("b", "OTHER", "أخرى", 0, 0), line("c", null, "كهرباء ومياه", 1_000_000, 40)]));
    const slices = screen.getAllByTestId("pnl-pie-slice");
    expect(slices.map((slice) => slice.getAttribute("class")?.split(" ")[0])).toEqual(["fill-chart-a", "fill-chart-b"]);
    expect(screen.getAllByTestId("pnl-pie-legend-row").map((row) => row.textContent)).toEqual(["إيجار60%", "كهرباء ومياه40%"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("إيجار 60%، كهرباء ومياه 40%");
  });

  test("a single category is the whole circle, and a period with no spending says so instead of drawing", () => {
    draw(report([line("a", "RENT", "إيجار", 500, 100)]));
    expect(screen.getByTestId("pnl-pie-slice").tagName.toLowerCase()).toBe("circle");
    cleanup();
    draw(report([line("a", "RENT", "إيجار", 0, 0)]));
    expect(screen.queryByTestId("pnl-pie")).toBeNull();
    expect(screen.getByTestId("pnl-pie-empty").textContent).toBe("لا مصروفات في هذه الفترة");
  });

  test("ruled 2026-11-26: the slices' stroke is the chart token's, thinner than before", () => {
    draw(report([line("a", "RENT", "إيجار", 1_500_000, 60), line("c", null, "كهرباء ومياه", 1_000_000, 40)]));
    for (const slice of screen.getAllByTestId("pnl-pie-slice")) expect(slice.getAttribute("stroke-width")).toBe(String(CHART_STROKE.slice));
    expect(CHART_STROKE.slice).toBeLessThan(1);
  });

  test("a slice past half the circle takes the large arc, and a slice below half does not", () => {
    expect(slicePath(0, 0.6)).toContain(" 0 1 1 ");
    expect(slicePath(0.6, 1)).toContain(" 0 0 1 ");
  });
});
