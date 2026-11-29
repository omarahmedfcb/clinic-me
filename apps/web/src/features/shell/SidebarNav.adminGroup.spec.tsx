// HOME-DESIGN §7 (ruled 2026-11-21): a practising owner or admin keeps the doctor's day at the top and folds every admin section
// into «إدارة العيادة», closed at first, remembered per user; nobody else's sidebar changes, and the current section is never hidden.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { SidebarNav } from "./SidebarNav.tsx";
import { adminGroupMemoryKey, foldedGroupOrder, foldsAdminGroup, NAV_ITEMS, visibleNavItems } from "./navigation.ts";

const CAPABILITIES = [...new Set(NAV_ITEMS.flatMap((item) => [...(item.capability === undefined ? [] : [item.capability]), ...(item.anyOf ?? [])]))];
const summary = (denied: readonly string[]) => Object.fromEntries(CAPABILITIES.map((c) => [c, denied.includes(c) ? "none" : "full"]));
const PRACTISING = summary([]);
const NOT_PRACTISING = summary(["visits.readContent"]);
const DOCTOR = summary(["patients.browse", "services.manage", "users.manage", "auditLog.read", "clinicSettings.manage"]);

function renderNav(role: string, permissions: Record<string, string>, currentKey: string | null = "shell.nav.today", userId = "u1") {
  return render(
    <LocaleProvider>
      <SidebarNav items={visibleNavItems(permissions)} currentKey={currentKey} onNavigate={() => {}} foldAdmin={foldsAdminGroup(role, permissions)} userId={userId} />
    </LocaleProvider>,
  );
}
const link = (key: Parameters<typeof t>[0]) => screen.queryByRole("link", { name: t(key) });

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the folded admin group (HOME-DESIGN §7)", () => {
  test("the group is the ruled list: the doctor's daily entries and payments stay out of it (reversed on the #310 preview), the patient book is in it", () => {
    expect(NAV_ITEMS.filter((item) => item.group !== "admin").map((item) => item.key)).toEqual([
      "shell.nav.today", "shell.nav.queue", "shell.nav.visits", "shell.nav.myPatients", "shell.nav.payments",
    ]);
    expect(NAV_ITEMS.find((item) => item.key === "shell.nav.patients")?.group).toBe("admin");
  });

  test("the group's own list, in order, «لوحة الإدارة» first (HOME-DESIGN §8, 2026-11-22)", () => {
    // DESIGN-SYSTEM.md §4 (2026-11-29): people, then operations, then money and records, in the folded group only.
    expect(foldedGroupOrder(NAV_ITEMS.filter((item) => item.group === "admin")).map((item) => item.key)).toEqual([
      "shell.nav.dashboard", "shell.nav.patients",
      "shell.nav.users", "shell.nav.doctors",
      "shell.nav.schedules", "shell.nav.services", "shell.nav.timesheet", "shell.nav.inventory",
      "shell.nav.reports", "shell.nav.audit", "shell.nav.messages", "shell.nav.settings",
    ]);
  });

  test("three unlabelled separators open the people, operations and money-and-records sections (DESIGN-SYSTEM.md §4)", () => {
    renderNav("ADMIN", PRACTISING);
    fireEvent.click(screen.getByTestId("nav-admin-group-toggle"));
    const separators = screen.getAllByTestId("nav-admin-separator");
    expect(separators).toHaveLength(3);
    for (const separator of separators) expect(separator.textContent).toBe("");
    expect(separators.map((separator) => separator.nextElementSibling?.textContent)).toEqual([
      t("shell.nav.users"), t("shell.nav.schedules"), t("shell.nav.reports"),
    ]);
  });

  test("a section with nothing visible draws no stray separator, and the flat sidebar draws none", () => {
    renderNav("ADMIN", summary(["users.manage", "doctorSchedules.manage", "services.manage", "attendance.manage", "inventory.read", "inventory.purchase"]));
    fireEvent.click(screen.getByTestId("nav-admin-group-toggle"));
    expect(screen.getAllByTestId("nav-admin-separator")).toHaveLength(1);
    cleanup();
    renderNav("OWNER", NOT_PRACTISING);
    expect(screen.queryAllByTestId("nav-admin-separator")).toEqual([]);
  });

  test("only an owner or admin holding a doctor record folds", () => {
    expect(foldsAdminGroup("ADMIN", PRACTISING)).toBe(true);
    expect(foldsAdminGroup("OWNER", PRACTISING)).toBe(true);
    expect(foldsAdminGroup("ADMIN", NOT_PRACTISING)).toBe(false);
    expect(foldsAdminGroup("OWNER", NOT_PRACTISING)).toBe(false);
    expect(foldsAdminGroup("DOCTOR", DOCTOR)).toBe(false);
    expect(foldsAdminGroup("RECEPTIONIST", NOT_PRACTISING)).toBe(false);
  });

  test("a practising admin sees the daily entries at the top and the group closed on first use", () => {
    renderNav("ADMIN", PRACTISING);
    expect(link("shell.nav.today")).not.toBeNull();
    expect(link("shell.nav.visits")).not.toBeNull();
    expect(link("shell.nav.myPatients")).not.toBeNull();
    expect(screen.getByTestId("nav-admin-group-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(link("shell.nav.payments")).not.toBeNull();
    expect(link("shell.nav.settings")).toBeNull();
    expect(link("shell.nav.patients")).toBeNull();
    fireEvent.click(screen.getByTestId("nav-admin-group-toggle"));
    expect(link("shell.nav.settings")).not.toBeNull();
    expect(link("shell.nav.patients")).not.toBeNull();
  });

  test("the choice is remembered per user: reopened after a remount, and not for another user", () => {
    renderNav("ADMIN", PRACTISING, "shell.nav.today", "u1");
    fireEvent.click(screen.getByTestId("nav-admin-group-toggle"));
    expect(window.localStorage.getItem(adminGroupMemoryKey("u1"))).toBe("true");
    cleanup();
    renderNav("ADMIN", PRACTISING, "shell.nav.today", "u1");
    expect(screen.getByTestId("nav-admin-group-toggle").getAttribute("aria-expanded")).toBe("true");
    cleanup();
    renderNav("OWNER", PRACTISING, "shell.nav.today", "u2");
    expect(screen.getByTestId("nav-admin-group-toggle").getAttribute("aria-expanded")).toBe("false");
  });

  test("the current section is never hidden: a closed group opens around it without changing the remembered choice", () => {
    window.localStorage.setItem(adminGroupMemoryKey("u1"), "false");
    renderNav("ADMIN", PRACTISING, "shell.nav.settings");
    expect(link("shell.nav.settings")?.getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("nav-admin-group-toggle").getAttribute("data-current")).toBe("true");
    expect(window.localStorage.getItem(adminGroupMemoryKey("u1"))).toBe("false");
    fireEvent.click(screen.getByTestId("nav-admin-group-toggle"));
    expect(link("shell.nav.settings")).toBeNull();
  });

  test.each([
    ["a non-practising admin", "ADMIN", NOT_PRACTISING],
    ["a non-practising owner", "OWNER", NOT_PRACTISING],
    ["a doctor", "DOCTOR", DOCTOR],
    ["a receptionist", "RECEPTIONIST", NOT_PRACTISING],
  ])("%s keeps the flat sidebar, every section visible", (_label, role, permissions) => {
    renderNav(role, permissions);
    expect(screen.queryByTestId("nav-admin-group")).toBeNull();
    for (const item of visibleNavItems(permissions)) expect(link(item.key)).not.toBeNull();
  });

  test("blocked storage: the group still folds and opens, starting closed", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    renderNav("ADMIN", PRACTISING);
    expect(screen.getByTestId("nav-admin-group-toggle").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByTestId("nav-admin-group-toggle"));
    expect(link("shell.nav.settings")).not.toBeNull();
  });
});
