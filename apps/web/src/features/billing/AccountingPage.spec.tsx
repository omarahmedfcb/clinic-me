// Ruled 2026-11-26: «التقارير» becomes «المحاسبة», with tabs for the dashboard (profit and loss and its expenses breakdown), «المدفوعات» and
// «المصروفات»; the payments tab adds two pies, income by service type and by doctor, for the owner and the admin only.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { AccountingPage } from "./AccountingPage.tsx";

const REPORT = {
  period: "MONTH", on: "2026-11", from: "2026-11-01", to: "2026-11-30", collectedMinor: 100_000,
  byMethod: [{ method: "CASH", totalMinor: 100_000 }],
  byDoctor: [
    { doctorId: "d1", doctorName: "د. منى سيد", collectedMinor: 75_000, chargedMinor: 75_000, outstandingMinor: 0, charges: 3 },
    { doctorId: "d2", doctorName: "د. هشام", collectedMinor: 25_000, chargedMinor: 25_000, outstandingMinor: 0, charges: 1 },
  ],
  byServiceType: [{ type: "NEW", totalMinor: 50_000 }, { type: "FOLLOW_UP", totalMinor: 40_000 }, { type: "OTHER", totalMinor: 10_000 }],
  outstandingMinor: 0, outstanding: [], adjustments: [], aboveCeiling: [], scope: "CLINIC",
};
const PNL = { from: "2026-11-01", to: "2026-11-30", currency: "EGP", scope: "clinic", branchName: null, incomeMinor: 100_000, refundsMinor: 0,
  expensesMinor: 30_000, netMinor: 70_000, categories: [{ categoryId: "c1", key: "RENT", nameAr: "إيجار", amountMinor: 30_000, count: 1, sharePercent: 100 }] };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const answer = async (path: string) => json(path.startsWith("/api/reports/payments") ? REPORT : path.startsWith("/api/reports/profit-and-loss") ? PNL
  : path.startsWith("/api/expenses") || path === "/api/expense-categories" ? [] : {});

function show(permissions: Record<string, string>) {
  const authFetch = vi.fn(answer);
  render(<LocaleProvider><ToastProvider><AccountingPage authFetch={authFetch} currency="EGP" permissions={permissions} /></ToastProvider></LocaleProvider>);
  return authFetch;
}
const OWNER = { "reports.financial": "full", "expenses.read": "full", "expenses.record": "full", "payments.read": "full" };
afterEach(cleanup);

describe("«المحاسبة»", () => {
  test("an owner or admin gets three tabs, opening on the dashboard's profit and loss with its expenses pie", async () => {
    show(OWNER);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("المحاسبة");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["لوحة المحاسبة", "المدفوعات", "المصروفات"]);
    expect(await screen.findByTestId("pnl-pie")).toBeDefined();
  });

  test("the payments tab adds income by service type and by doctor as pies, each slice's share in its legend", async () => {
    show(OWNER);
    fireEvent.click(screen.getByRole("tab", { name: "المدفوعات" }));
    const byService = await screen.findByTestId("income-by-service");
    expect(within(byService).getAllByTestId("income-by-service-legend-row").map((row) => row.textContent)).toEqual(["كشف50%", "إعادة كشف40%", "مواد وبنود أخرى10%"]);
    const byDoctor = screen.getByTestId("income-by-doctor");
    expect(within(byDoctor).getAllByTestId("income-by-doctor-legend-row").map((row) => row.textContent)).toEqual(["د. منى سيد75%", "د. هشام25%"]);
  });

  test("the expenses tab is the ledger and categories, and a category in the dashboard opens it", async () => {
    show(OWNER);
    fireEvent.click(await screen.findByTestId("pnl-open-RENT"));
    expect(screen.getByRole("tab", { name: "المصروفات" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByTestId("ledger-category")).toBeDefined();
  });

  test("a doctor, reading their own payments only, gets that one tab and no pies", async () => {
    show({ "reports.financial": "own", "payments.read": "own" });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["المدفوعات"]);
    await screen.findAllByText("د. منى سيد");
    expect(screen.queryByTestId("income-by-service")).toBeNull();
    expect(screen.queryByTestId("income-by-doctor")).toBeNull();
  });
});
