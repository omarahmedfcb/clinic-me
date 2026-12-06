// EXPENSES-DESIGN: the screen's share. The month opens, a void is struck with who and why, a void needs a reason, refunds a branch
// cannot be held to are said, not zeroed, and a reader without expenses.record sees no add or void control.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ExpensesPage } from "./ExpensesPage.tsx";

const RENT = { id: "k-rent", key: "RENT", nameAr: "إيجار" };
const POWER = { id: "k-power", key: null, nameAr: "كهرباء ومياه" };
const CATEGORIES = [{ ...RENT, isActive: true }, { id: "k-other", key: "OTHER", nameAr: "أخرى", isActive: true }, { ...POWER, isActive: true }];
const ROWS = [
  { id: "e1", expenseDate: "2026-10-01", category: RENT, amountMinor: 1_500_000, currency: "EGP", note: "إيجار أكتوبر", source: "MANUAL",
    branchId: "b1", branchName: "الفرع الرئيسي", enteredBy: "سارة", file: null, void: null },
  { id: "e2", expenseDate: "2026-10-03", category: POWER, amountMinor: 9_900, currency: "EGP", note: null, source: "MANUAL",
    branchId: "b1", branchName: "الفرع الرئيسي", enteredBy: "سارة", file: null, void: { reason: "مكرر", by: "سارة", at: "2026-10-03T10:00:00Z" } },
];
const PNL = (refundsMinor: number | null) => ({
  from: "2026-10-01", to: "2026-10-31", currency: "EGP", scope: refundsMinor === null ? "branch" : "clinic", branchName: refundsMinor === null ? "فرع الدقي" : null,
  incomeMinor: 7_000_000, refundsMinor, expensesMinor: 1_500_000, netMinor: 7_000_000 - (refundsMinor ?? 0) - 1_500_000,
  categories: [{ categoryId: "k-rent", key: "RENT", nameAr: "إيجار", amountMinor: 1_500_000, count: 1, sharePercent: 100 }],
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPage(options: { canRecord?: boolean; refundsMinor?: number | null } = {}) {
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/reports/profit-and-loss")) return json(PNL(options.refundsMinor === undefined ? 300_000 : options.refundsMinor));
    if (path === "/api/clinic-identity") return json({ name: "عيادة النيل", nameEn: "Nile Clinic", hasLogo: false });
    if (path.endsWith("/void") && init?.method === "POST") return json({ voided: true });
    if (path === "/api/expense-categories" && init?.method === "POST") return json({ id: "k-new", key: null, nameAr: "قرطاسية", isActive: true }, 201);
    if (path.endsWith("/active")) return json({ ...POWER, isActive: false });
    if (path === "/api/expense-categories") return json(CATEGORIES);
    if (path.startsWith("/api/expenses/export")) return new Response(new Blob(["xlsx"]), { status: 200, headers: { "content-disposition": 'attachment; filename="expenses_2026-10-01_2026-10-31.xlsx"' } });
    return json(ROWS);
  });
  render(
    <LocaleProvider>
      <ToastProvider>
        <ExpensesPage authFetch={authFetch} currency="EGP" canRecord={options.canRecord ?? true} now={new Date(2026, 9, 15)} />
      </ToastProvider>
    </LocaleProvider>,
  );
  return authFetch;
}

afterEach(cleanup);

describe("the expenses screen", () => {
  test("opens on this month and lists the ledger, a voided row struck with who and why", async () => {
    const authFetch = renderPage();
    await screen.findByText("إيجار أكتوبر");
    expect(authFetch.mock.calls[0]![0]).toBe("/api/expenses?from=2026-10-01&to=2026-10-31");
    expect(screen.getByTestId("expense-voided").textContent).toBe("ألغاه سارة: مكرر");
    expect(screen.queryByTestId("void-e2")).toBeNull();
  });

  test("a void cannot be sent without a reason, and is sent with one", async () => {
    const authFetch = renderPage();
    fireEvent.click(await screen.findByTestId("void-e1"));
    const confirm = await screen.findByTestId("void-confirm");
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("void-reason"), { target: { value: "أُدخل مرتين" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(authFetch.mock.calls.some(([path]) => path === "/api/expenses/e1/void")).toBe(true));
    const sent = authFetch.mock.calls.find(([path]) => path === "/api/expenses/e1/void")![1]!;
    expect(JSON.parse(String(sent.body))).toEqual({ reason: "أُدخل مرتين" });
  });

  test("the profit and loss shows refunds subtracted in the clinic view, and says so when a branch cannot be held to them", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    expect(screen.getByTestId("pnl-refunds").textContent).toContain("3,000");
    cleanup();
    renderPage({ refundsMinor: null });
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    expect(screen.getByTestId("pnl-refunds").textContent).toBe("لا تُنسب إلى فرع، وتظهر في عرض العيادة كلها");
  });

  test("zero refunds read as zero on the screen and the sheet, never «-0.00» (QA P17)", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderPage({ refundsMinor: 0 });
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    expect(screen.getByTestId("pnl-refunds").textContent).not.toContain("-");
    expect(screen.getByTestId("pnl-refunds").textContent).toContain("0.00");
    fireEvent.click(screen.getByTestId("pnl-print"));
    expect((await screen.findByTestId("pnl-sheet-refunds")).textContent).not.toContain("-");
    print.mockRestore();
  });

  test("the ledger filters by source, and says each row's source", async () => {
    const authFetch = renderPage();
    await screen.findByText("إيجار أكتوبر");
    expect(screen.getAllByText("يدوي").filter((element) => element.tagName !== "OPTION")).toHaveLength(2);
    fireEvent.change(screen.getByTestId("ledger-source"), { target: { value: "SALARY" } });
    await waitFor(() => expect(authFetch.mock.calls.some(([path]) => path === "/api/expenses?from=2026-10-01&to=2026-10-31&source=SALARY")).toBe(true));
  });

  test("a category in the profit and loss opens the ledger filtered to it, over the same range", async () => {
    const authFetch = renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    fireEvent.click(screen.getByTestId("pnl-open-RENT"));
    await waitFor(() => expect(authFetch.mock.calls.some(([path]) => path === "/api/expenses?from=2026-10-01&to=2026-10-31&categoryId=k-rent")).toBe(true));
    expect(screen.getByRole("tab", { name: "السجل" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByTestId("ledger-category") as HTMLSelectElement).value).toBe("k-rent");
  });

  test("the profit and loss prints on one Arabic sheet, the second exception to Q45: its range, its branch, its lines and categories", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderPage({ refundsMinor: null });
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    fireEvent.click(screen.getByTestId("pnl-print"));
    const sheet = await screen.findByTestId("pnl-sheet");
    expect([sheet.getAttribute("lang"), sheet.getAttribute("dir")]).toEqual(["ar", "rtl"]);
    expect(screen.getByTestId("pnl-sheet-heading").textContent?.replace(/[‎‏⁦-⁩]/g, "")).toBe("1/10/2026 – 31/10/2026 · فرع الدقي");
    expect(screen.getByTestId("pnl-sheet-refunds").textContent).toBe("لا تُنسب إلى فرع، وتظهر في عرض العيادة كلها");
    expect(screen.getByTestId("pnl-sheet-net").textContent).toContain("55,000");
    expect(screen.getAllByTestId("pnl-sheet-row").map((row) => row.firstElementChild?.textContent)).toEqual(["إيجار"]);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    print.mockRestore();
  });

  test("the sheet's date range reads start to end in Arabic: the bare range is set left to right, or the page reverses it (#337 review)", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderPage({ refundsMinor: null });
    fireEvent.click(await screen.findByRole("tab", { name: "الأرباح والخسائر" }));
    fireEvent.click(screen.getByTestId("pnl-print"));
    const range = await screen.findByTestId("pnl-sheet-range");
    expect(range.getAttribute("dir")).toBe("ltr");
    expect(range.textContent?.replace(/[‎‏⁦-⁩]/g, "")).toBe("1/10/2026 – 31/10/2026");
    print.mockRestore();
  });

  test("the ledger exports under the filters it shows, the range included", async () => {
    const authFetch = renderPage();
    await screen.findByText("إيجار أكتوبر");
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    fireEvent.change(screen.getByTestId("ledger-category"), { target: { value: "k-power" } });
    fireEvent.change(screen.getByTestId("ledger-source"), { target: { value: "MANUAL" } });
    fireEvent.click(screen.getByTestId("ledger-export"));
    await waitFor(() => expect(authFetch.mock.calls.map(([path]) => path))
      .toContain("/api/expenses/export?from=2026-10-01&to=2026-10-31&categoryId=k-power&source=MANUAL"));
  });

  test("the categories tab marks the built-ins, offers no switch for them, adds the clinic's own and switches it off", async () => {
    const authFetch = renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: "البنود" }));
    expect(screen.getByTestId("category-builtin-k-rent").textContent).toBe("أساسي");
    expect(screen.queryByTestId("category-toggle-k-rent")).toBeNull();
    fireEvent.click(screen.getByTestId("category-toggle-k-power"));
    await waitFor(() => expect(authFetch.mock.calls.some(([path, init]) => path === "/api/expense-categories/k-power/active" && init?.body === JSON.stringify({ isActive: false }))).toBe(true));
    fireEvent.change(screen.getByTestId("category-name"), { target: { value: " قرطاسية " } });
    fireEvent.click(screen.getByTestId("category-add"));
    await waitFor(() => expect(authFetch.mock.calls.some(([path, init]) => path === "/api/expense-categories" && init?.body === JSON.stringify({ nameAr: "قرطاسية" }))).toBe(true));
  });

  test("a reader without expenses.record sees neither add nor void", async () => {
    renderPage({ canRecord: false });
    await screen.findByText("إيجار أكتوبر");
    expect(screen.queryByTestId("expense-add")).toBeNull();
    expect(screen.queryByTestId("void-e1")).toBeNull();
  });
});
