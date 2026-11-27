// Every sidebar entry carries an icon from the one lucide set, at the one size and stroke; the #320 preview found «المخزون» without one.
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Package } from "lucide-react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { SidebarNav } from "./SidebarNav.tsx";
import { NAV_ICONS } from "./nav-icons.tsx";
import { NAV_ITEMS } from "./navigation.ts";

afterEach(cleanup);

test("every sidebar entry has an icon", () => {
  expect(NAV_ITEMS.map((item) => item.key).filter((key) => NAV_ICONS[key] === undefined)).toEqual([]);
});

test("inventory carries its own icon", () => {
  expect(NAV_ICONS["shell.nav.inventory"]).toBe(Package);
});

test("the rendered «المخزون» entry draws its icon", () => {
  const items = NAV_ITEMS.filter((item) => item.key === "shell.nav.inventory");
  render(<LocaleProvider><SidebarNav items={items} currentKey={null} onNavigate={() => {}} foldAdmin={false} userId="u1" /></LocaleProvider>);
  expect(screen.getByRole("link", { name: t("shell.nav.inventory") }).querySelector("svg")).not.toBeNull();
});
