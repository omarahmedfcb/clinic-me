// INVENTORY-DESIGN §10: «شراء» opens a new purchase invoice from the items tab and from «فواتير الشراء», for a holder of
// inventory.purchase only; the invoice list shows the supplier's own invoice number.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { InventoryPage } from "./InventoryPage.tsx";

const MAIN = { id: "11111111-1111-4111-8111-111111111111", name: "الفرع الرئيسي", nameEn: "Main", isDefault: true, status: "ACTIVE" as const };
const ME: CurrentUser = {
  user: { id: "u1", fullName: "منى", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "inventory.purchase": "full", "inventory.manage": "full" },
  branches: [MAIN], isMultiBranch: false,
};
const INVOICE = { id: "inv1", branchId: MAIN.id, branchName: MAIN.name, supplierName: "شركة النيل", supplierInvoiceNumber: "F-2041", purchasedOn: "2026-11-20",
  totalMinor: 30_000, currency: "EGP", enteredBy: "منى", file: null, used: false, void: null, lines: [] };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderWith(page: (authFetch: (path: string) => Promise<Response>) => JSX.Element) {
  vi.stubGlobal("fetch", vi.fn(async (path: string) => json(path === "/api/auth/me" ? ME : {})));
  const authFetch = vi.fn(async (path: string) => json(path === "/api/inventory/items" || path === "/api/inventory/purchase/items" || path.startsWith("/api/inventory/suppliers") ? []
    : path.startsWith("/api/inventory/invoices") ? [INVOICE] : {}));
  render(<LocaleProvider><ToastProvider><SessionProvider initialToken="t" initialMe={ME} onSignedOut={() => {}}>{page(authFetch)}</SessionProvider></ToastProvider></LocaleProvider>);
}

test("the items tab carries «شراء» for a holder of inventory.purchase, and it opens a new purchase invoice", async () => {
  renderWith((authFetch) => <InventoryPage authFetch={authFetch} currency="EGP" canRead canManage canPurchase now={new Date(2026, 10, 24)} />);
  const button = await screen.findByTestId("items-purchase");
  expect(button.textContent).toBe("شراء");
  fireEvent.click(button);
  expect(await screen.findByTestId("invoice-number")).toBeDefined();
  expect(screen.getByText("فاتورة شراء جديدة")).toBeDefined();
});

test("a member without inventory.purchase sees no «شراء» on the items tab", async () => {
  renderWith((authFetch) => <InventoryPage authFetch={authFetch} currency="EGP" canRead canManage canPurchase={false} now={new Date(2026, 10, 24)} />);
  await screen.findByTestId("item-add");
  expect(screen.queryByTestId("items-purchase")).toBeNull();
});

test("ruled 2026-11-26: «فواتير الشراء» is a tab of «المخزون», between the items and the reports", async () => {
  renderWith((authFetch) => <InventoryPage authFetch={authFetch} currency="EGP" canRead canManage canPurchase now={new Date(2026, 10, 24)} />);
  await screen.findByTestId("item-add");
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["الأصناف", "فواتير الشراء", "التقارير"]);
});

test("a receptionist granted purchases opens «المخزون» on its only tab, «فواتير الشراء», and sees no items or reports", async () => {
  renderWith((authFetch) => <InventoryPage authFetch={authFetch} currency="EGP" canRead={false} canManage={false} canPurchase now={new Date(2026, 10, 24)} />);
  expect((await screen.findByTestId("invoice-number-cell")).textContent).toBe("#F-2041");
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["فواتير الشراء"]);
  expect(screen.queryByTestId("item-add")).toBeNull();
});

test("«فواتير الشراء» carries «شراء», and lists each invoice with the supplier's own number", async () => {
  renderWith((authFetch) => <InventoryPage authFetch={authFetch} currency="EGP" canRead canManage canPurchase now={new Date(2026, 10, 24)} />);
  fireEvent.click(await screen.findByTestId("inventory-tab-invoices"));
  expect((await screen.findByTestId("invoice-number-cell")).textContent).toBe("#F-2041");
  const button = screen.getByTestId("invoice-add");
  expect(button.textContent).toBe("شراء");
  fireEvent.click(button);
  expect(await screen.findByTestId("invoice-number")).toBeDefined();
});
