// DESIGN-SYSTEM.md v2 stage 3b: the sidebar's folded group as an entry of its own, and the remaining screens in the v2 language:
// the audit log and the doctor's consultations under a Cairo title, their empty states with an icon, and the operator's sign-in card.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { AuditLogPage } from "../audit/AuditLogPage.tsx";
import { OperatorLogin } from "../platform/OperatorLogin.tsx";
import { ConsultationsPage } from "../visits/ConsultationsPage.tsx";
import { SidebarNav } from "./SidebarNav.tsx";
import { NAV_ITEMS, visibleNavItems } from "./navigation.ts";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const api = async (path: string): Promise<Response> =>
  path.startsWith("/api/audit-log/filters") ? json({ actors: [], entityTypes: [] })
    : path.startsWith("/api/audit-log") ? json({ events: [], total: 0 })
      : path === "/api/visits/open" ? json([]) : json({});
const inLocale = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);
const EVERY = Object.fromEntries(NAV_ITEMS.map((item) => [item.capability, "full"]));
afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("stage 3b in the v2 language", () => {
  test("the folded group's toggle is an entry with its icon, and carries the active bar when it hides the current section", () => {
    inLocale(<SidebarNav items={visibleNavItems(EVERY)} currentKey="shell.nav.audit" onNavigate={() => {}} foldAdmin userId="u1" />);
    const toggle = screen.getByTestId("nav-admin-group-toggle");
    expect(within(toggle).getByTestId("nav-admin-group-icon")).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.className).toContain("border-primary");
    expect(toggle.className).toContain("bg-primary-soft");
  });

  test("the audit log's title is the screen's heading in Cairo, and an empty log says so under its icon", async () => {
    inLocale(<AuditLogPage authFetch={api} />);
    await screen.findByText(t("audit.empty"));
    expect(screen.getByRole("heading", { level: 1, name: t("audit.title") }).className).toContain("font-heading");
    expect(screen.getByTestId("empty-state-icon")).toBeTruthy();
  });

  test("no open consultation is an empty state with its icon and the one way back to the queue", async () => {
    inLocale(<ConsultationsPage authFetch={api} onGoToQueue={() => {}} />);
    const empty = await screen.findByTestId("no-open-consultations");
    expect(within(empty).getByTestId("empty-state-icon")).toBeTruthy();
    expect(within(empty).getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: t("consultations.title") }).className).toContain("font-heading");
  });

  test("the operator's sign-in is one card on the page background, with the logo over the title", () => {
    inLocale(<OperatorLogin onSignedIn={() => {}} />);
    const card = screen.getByTestId("platform-login");
    expect(card.className).toContain("rounded-card");
    expect(card.parentElement?.className).toContain("bg-surface-page");
    expect(within(card).getAllByRole("img").length).toBeGreaterThan(0);
    expect(within(card).getByRole("heading", { level: 1 }).className).toContain("font-heading");
  });
});
