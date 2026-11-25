// INVENTORY-DESIGN §10: the two inventory A4 reports print in Arabic, the fifth exception to Q45, with Arabic labels and Latin digits.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ReportsPanel } from "./ReportsPanel.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
afterEach(cleanup);

const STOCK = { currency: "EGP", rows: [{ itemId: "i1", name: "Gloves", unit: "box", onHand: 4, valueMinor: 38_000, nearestExpiry: "2027-03-09" }] };
const ROW = { itemId: "i1", name: "Gloves", unit: "box", branchId: "b1", branchName: "الفرع الرئيسي", opening: 0, purchased: 4, consumed: 0, adjustedIn: 0, adjustedOut: 0,
  shortfall: 0, closing: 4, openingMinor: 0, purchasedMinor: 38_000, consumedMinor: 0, adjustedInMinor: 0, adjustedOutMinor: 0, closingMinor: 38_000 };
function renderPanel() {
  const authFetch = vi.fn(async (path: string) => {
    if (path === "/api/inventory/reports/stock") return json(STOCK);
    if (path.startsWith("/api/inventory/reports/movement")) return json({ currency: "EGP", month: "2026-11", rows: [ROW] });
    if (path === "/api/clinic-identity") return json({ name: "عيادة النيل", nameEn: "Nile Clinic", hasLogo: false });
    return json({});
  });
  render(<LocaleProvider><ReportsPanel authFetch={authFetch} today="2026-11-24" /></LocaleProvider>);
}
const headers = () => [...screen.getByTestId("sheet-head").querySelectorAll("th")].map((th) => th.textContent);

test("the stock report prints on an Arabic sheet: its title, its column labels, and the expiry in Latin digits", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  renderPanel();
  await waitFor(() => expect((screen.getByTestId("print-stock") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByTestId("print-stock"));
  const sheet = await screen.findByTestId("inventory-sheet");
  expect([sheet.getAttribute("lang"), sheet.getAttribute("dir")]).toEqual(["ar", "rtl"]);
  expect(screen.getByTestId("sheet-title").textContent).toBe("تقرير المخزون");
  expect(headers()).toEqual(["الصنف", "الرصيد", "القيمة بسعر الشراء", "أقرب صلاحية"]);
  expect(sheet.textContent).toContain("إجمالي القيمة");
  expect(sheet.textContent?.replace(/[‎‏⁦-⁩]/g, "")).toContain("9/3/2027");
  expect(sheet.textContent).not.toMatch(/[٠-٩]/);
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  print.mockRestore();
});

test("the monthly movement report prints on an Arabic sheet with its Arabic column labels", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  renderPanel();
  await waitFor(() => expect((screen.getByTestId("print-movement") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByTestId("print-movement"));
  const sheet = await screen.findByTestId("inventory-sheet");
  expect([sheet.getAttribute("lang"), sheet.getAttribute("dir")]).toEqual(["ar", "rtl"]);
  expect(screen.getByTestId("sheet-title").textContent).toBe("تقرير الحركة الشهري · 2026-11");
  expect(headers()).toEqual(["الصنف", "الفرع", "أول المدة", "مشتريات", "مستهلك في الكشوف", "تسوية بالإضافة", "تسوية بالخصم", "عجز", "آخر المدة"]);
  expect(sheet.textContent).not.toMatch(/[٠-٩]/);
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  print.mockRestore();
});
