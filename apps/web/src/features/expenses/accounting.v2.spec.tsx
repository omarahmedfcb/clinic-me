// DESIGN-SYSTEM.md v2 stage 3b: «المحاسبة» in the v2 language: the ledger as a banded table with its source as a pill, the profit and
// loss figures as stat cells keeping their test ids, the categories as a banded table, and an empty ledger offering its one action to a writer.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ExpensesPage } from "./ExpensesPage.tsx";

const RENT = { id: "k-rent", key: "RENT", nameAr: "إيجار" };
const ROW = { id: "e1", expenseDate: "2026-10-01", category: RENT, amountMinor: 1_500_000, currency: "EGP", note: "إيجار أكتوبر", source: "PURCHASE",
  branchId: "b1", branchName: "الفرع الرئيسي", enteredBy: "سارة", file: null, void: null };
const PNL = { from: "2026-10-01", to: "2026-10-31", currency: "EGP", scope: "clinic", branchName: null, incomeMinor: 7_000_000, refundsMinor: 300_000,
  expensesMinor: 1_500_000, netMinor: 5_200_000, categories: [{ categoryId: "k-rent", key: "RENT", nameAr: "إيجار", amountMinor: 1_500_000, count: 1, sharePercent: 100 }] };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

function renderPage(rows: unknown[], canRecord = true) {
  const authFetch = vi.fn(async (path: string) =>
    path.startsWith("/api/reports/profit-and-loss") ? json(PNL)
      : path === "/api/expense-categories" ? json([{ ...RENT, isActive: true }]) : json(rows));
  render(<LocaleProvider><ToastProvider><ExpensesPage authFetch={authFetch} currency="EGP" canRecord={canRecord} now={new Date(2026, 9, 15)} /></ToastProvider></LocaleProvider>);
}
const banded = (element: HTMLElement) => element.closest("table")?.querySelector("thead tr")?.className ?? "";
afterEach(cleanup);

describe("«المحاسبة» in the v2 language (stage 3b)", () => {
  test("the ledger is a banded table whose source is a pill, a purchase-linked expense told apart", async () => {
    renderPage([ROW]);
    const note = await screen.findByText("إيجار أكتوبر");
    expect(banded(note)).toContain("bg-surface-sunken");
    expect(screen.getByTestId("expense-source-e1").className).toContain("rounded-full");
    expect(screen.getByTestId("expense-source-e1").className).toContain("bg-info-soft");
  });

  test("the profit and loss figures are stat cells, each keeping its test id on its value", async () => {
    renderPage([ROW]);
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    const figures = screen.getByTestId("pnl-figures");
    for (const id of ["pnl-income", "pnl-refunds", "pnl-expenses", "pnl-net"]) {
      expect(within(figures).getByTestId(`${id}-cell-icon`)).toBeTruthy();
      expect(within(figures).getByTestId(id).textContent).toMatch(/\d/);
    }
    expect(banded(screen.getByTestId("pnl-open-RENT"))).toContain("bg-surface-sunken");
  });

  test("an empty ledger offers adding an expense to a writer, with its icon, and nothing to a reader", async () => {
    renderPage([]);
    expect(await screen.findByTestId("expense-add-empty")).toBeTruthy();
    expect(screen.getByTestId("empty-state-icon").querySelector("svg")).toBeTruthy();
    cleanup();
    renderPage([], false);
    await screen.findByTestId("empty-state-icon");
    expect(screen.queryByTestId("expense-add-empty")).toBeNull();
  });
});
