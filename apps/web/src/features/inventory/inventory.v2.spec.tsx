// DESIGN-SYSTEM.md v2 stage 3b: «المخزون» in the v2 language: the title in Cairo, the items as a banded table, the reports' figures as a
// stat strip that says it could not load rather than zero, and the purchase drawer's action bar carrying one unsaved mark.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { InventoryPage } from "./InventoryPage.tsx";
import { PurchaseForm } from "./PurchaseForm.tsx";
import { ReportsPanel } from "./ReportsPanel.tsx";

const MAIN = { id: "11111111-1111-4111-8111-111111111111", name: "Main", nameEn: "Main", isDefault: true, status: "ACTIVE" as const };
const ME: CurrentUser = {
  user: { id: "u1", fullName: "Mona", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "inventory.purchase": "full", "inventory.manage": "full" },
  branches: [MAIN], isMultiBranch: false,
};
const ITEM = { id: "i1", name: "Gloves", unit: "box", brand: null, barcode: null, active: true, reorderLevel: null,
  stock: [{ branchId: MAIN.id, branchName: "Main", onHand: 4, low: false, expired: 0, expiring: 0, reorderLevel: null, reorderSource: "NONE" }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("«المخزون» in the v2 language (stage 3b)", () => {
  test("the title is the page's heading in Cairo, and the items are a banded table under the items card", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => json(path === "/api/auth/me" ? ME : {})));
    const authFetch = vi.fn(async (path: string) => json(path === "/api/inventory/items" ? [ITEM] : []));
    render(<LocaleProvider><ToastProvider><SessionProvider initialToken="t" initialMe={ME} onSignedOut={() => {}}>
      <InventoryPage authFetch={authFetch} currency="EGP" canRead canManage canPurchase now={new Date(2026, 10, 24)} />
    </SessionProvider></ToastProvider></LocaleProvider>);
    await screen.findByText("Gloves");
    expect(screen.getByRole("heading", { level: 1, name: t("inventory.title") }).className).toContain("font-heading");
    const card = screen.getByTestId("inventory-items");
    expect(within(card).getByRole("table").querySelector("thead tr")?.className).toContain("bg-surface-sunken");
  });

  test("a failed stock read says the figures could not load, never zero", async () => {
    const authFetch = vi.fn(async (path: string) => (path === "/api/inventory/reports/stock" ? json({}, 500)
      : json({ currency: "EGP", month: "2026-11", rows: [] })));
    render(<LocaleProvider><ReportsPanel authFetch={authFetch} today="2026-11-24" /></LocaleProvider>);
    await waitFor(() => expect(screen.getByTestId("stock-total-value").textContent).toBe(t("home.couldNotLoad")));
    expect(screen.getByTestId("stock-items-value").textContent).toBe(t("home.couldNotLoad"));
  });

  test("the purchase drawer saves from its action bar, which carries the one unsaved mark once something is entered", async () => {
    const authFetch = vi.fn(async () => json([]));
    render(<LocaleProvider><PurchaseForm open onOpenChange={() => undefined} authFetch={authFetch} currency="EGP" today="2026-11-24" branchId="b" branchName="A"
      canManage onSaved={() => undefined} /></LocaleProvider>);
    const bar = await screen.findByTestId("action-bar");
    expect(within(bar).getByTestId("invoice-save")).toBeTruthy();
    expect(within(bar).getByTestId("invoice-total")).toBeTruthy();
    expect(screen.queryByTestId("invoice-unsaved")).toBeNull();
    fireEvent.change(screen.getByTestId("invoice-supplier"), { target: { value: "Nile Supplies" } });
    expect(screen.getAllByText(t("inventory.unsaved"))).toHaveLength(1);
    expect(within(bar).getByTestId("invoice-unsaved")).toBeTruthy();
  });
});
