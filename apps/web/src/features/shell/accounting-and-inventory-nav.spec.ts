// Ruled 2026-11-26: «التقارير» becomes «المحاسبة» and holds «المصروفات»; «فواتير الشراء» is a tab of «المخزون», reversing the #320 ruling.
import { expect, test } from "vitest";
import { ALL_TRANSLATION_KEYS, t } from "../../i18n/strings.ts";
import { activeNavKey, canOpen, NAV_ITEMS, visibleNavItems } from "./navigation.ts";

const keys = (permissions: Record<string, string>) => visibleNavItems(permissions).map((item) => item.key);

test("«المحاسبة» replaces «التقارير» and owns the expenses screen; «المصروفات» and «فواتير الشراء» are no longer sidebar entries", () => {
  expect(t("shell.nav.reports")).toBe("المحاسبة");
  expect(NAV_ITEMS.map((item) => item.key as string)).not.toContain("shell.nav.expenses");
  expect(NAV_ITEMS.map((item) => item.key as string)).not.toContain("shell.nav.purchases");
  expect(ALL_TRANSLATION_KEYS as readonly string[]).not.toContain("shell.nav.purchases");
  expect(activeNavKey("/expenses")).toBe("shell.nav.reports");
});

test("a receptionist granted purchases sees «المخزون» and may open it; one without the grant does not", () => {
  const granted = { "inventory.read": "none", "inventory.purchase": "full", "payments.read": "full" };
  expect(keys(granted)).toContain("shell.nav.inventory");
  expect(canOpen("/inventory", granted)).toBe(true);
  expect(keys({ "inventory.read": "none", "inventory.purchase": "none" })).not.toContain("shell.nav.inventory");
});

test("whoever reads expenses opens «المحاسبة» even without the payments report, and reception, holding neither, does not", () => {
  expect(canOpen("/reports", { "reports.financial": "none", "expenses.read": "full" })).toBe(true);
  expect(keys({ "reports.financial": "none", "expenses.read": "none", "payments.read": "full" })).not.toContain("shell.nav.reports");
});
