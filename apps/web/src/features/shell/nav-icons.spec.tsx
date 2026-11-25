// Every sidebar entry carries an icon from the one lucide set, at the one size and stroke; the #320 preview found «المخزون» without one.
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Package, ShoppingCart } from "lucide-react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { SidebarNav } from "./SidebarNav.tsx";
import { NAV_ICONS } from "./nav-icons.tsx";
import { NAV_ITEMS } from "./navigation.ts";

afterEach(cleanup);

test("every sidebar entry has an icon", () => {
  expect(NAV_ITEMS.map((item) => item.key).filter((key) => NAV_ICONS[key] === undefined)).toEqual([]);
});

test("inventory and purchase invoices carry their own icons", () => {
  expect(NAV_ICONS["shell.nav.inventory"]).toBe(Package);
  expect(NAV_ICONS["shell.nav.purchases"]).toBe(ShoppingCart);
});

test("the rendered «المخزون» and «فواتير الشراء» entries draw their icon", () => {
  const items = NAV_ITEMS.filter((item) => item.key === "shell.nav.inventory" || item.key === "shell.nav.purchases");
  render(<LocaleProvider><SidebarNav items={items} currentKey={null} onNavigate={() => {}} foldAdmin={false} userId="u1" /></LocaleProvider>);
  for (const key of ["shell.nav.inventory", "shell.nav.purchases"] as const) {
    expect(screen.getByRole("link", { name: t(key) }).querySelector("svg")).not.toBeNull();
  }
});
