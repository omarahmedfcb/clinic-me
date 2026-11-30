// DESIGN-SYSTEM.md v2 §2: the shell's primitives: the sidebar's active entry and amber counts, the user block and its menu, the
// clinic switcher at the top bar's start, and the patient search wired to the existing search and shown only to who may search.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { ClinicSwitcher } from "./ClinicSwitcher.tsx";
import { PatientSearch } from "./PatientSearch.tsx";
import { SidebarNav } from "./SidebarNav.tsx";
import { UserBlock } from "./UserBlock.tsx";
import { visibleNavItems } from "./navigation.ts";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const api = vi.fn(async (path: string) => json(path.startsWith("/api/patients?q=") ? [{ id: "p-1", fullNameAr: "سلمى طارق", fullNameEn: null, phoneE164: "+201000000009" }] : {}));
let permissions: Record<string, string> = {};
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<typeof import("../auth/session.tsx")>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api, me: { permissions, user: { id: "u1", fullName: "منى سالم" } } }) };
});

afterEach(() => { cleanup(); api.mockClear(); });
const inLocale = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);
const ALL = { "appointments.read": "full", "patients.write": "full", "payments.read": "full" };

describe("the sidebar", () => {
  test("the active entry: a soft teal fill, a 3 px bar on its outer edge, and bold text", () => {
    inLocale(<SidebarNav items={visibleNavItems(ALL)} currentKey="shell.nav.queue" onNavigate={() => {}} />);
    const active = screen.getByRole("link", { name: new RegExp(t("shell.nav.queue")) });
    expect(active.getAttribute("aria-current")).toBe("page");
    for (const token of ["bg-primary-soft", "text-primary", "font-bold", "border-s-[3px]", "border-primary"]) expect(active.className).toContain(token);
    expect(screen.getByRole("link", { name: t("shell.nav.today") }).className).toContain("border-transparent");
  });

  test("an entry that counts something carries an amber badge, and a count of zero draws none", () => {
    inLocale(<SidebarNav items={visibleNavItems(ALL)} currentKey={null} onNavigate={() => {}} counts={{ "shell.nav.queue": 3 }} />);
    const badge = screen.getByTestId("nav-count-shell.nav.queue");
    expect(badge.textContent).toBe("3");
    expect(badge.className).toContain("bg-amber-soft");
    cleanup();
    inLocale(<SidebarNav items={visibleNavItems(ALL)} currentKey={null} onNavigate={() => {}} counts={{ "shell.nav.queue": 0 }} />);
    expect(screen.queryByTestId("nav-count-shell.nav.queue")).toBeNull();
  });
});

describe("the user block", () => {
  test("initials, name and role, and a chevron that opens «بياناتي» and sign-out", () => {
    const navigate = vi.fn();
    const logout = vi.fn();
    inLocale(<UserBlock name="منى سالم" roleText="مسؤول" photo={null} onNavigate={navigate} onLogout={logout} />);
    expect(screen.getByTestId("avatar-initials").textContent).toBe("مس");
    const toggle = screen.getByTestId("user-menu-toggle");
    expect(toggle.textContent).toContain("منى سالم");
    expect(toggle.textContent).toContain("مسؤول");
    expect(screen.queryByTestId("account-menu")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByTestId("account-menu"));
    expect(navigate).toHaveBeenCalledWith("/me");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: t("shell.logout") }));
    expect(logout).toHaveBeenCalled();
  });
});

describe("the clinic switcher", () => {
  test("one clinic: its name as the heading and nothing to open", () => {
    inLocale(<ClinicSwitcher clinicName="عيادة النيل" logoUrl={null} others={[]} switching={false} onSwitch={() => {}} />);
    expect(screen.getByTestId("clinic-name").textContent).toBe("عيادة النيل");
    expect(screen.queryByTestId("clinic-switcher-toggle")).toBeNull();
  });

  test("another clinic: a chevron opens the list, and choosing one switches", () => {
    const onSwitch = vi.fn();
    inLocale(<ClinicSwitcher clinicName="عيادة النيل" logoUrl={null} others={[{ membershipId: "m2", tenantName: "عيادة الشفاء" }]} switching={false} onSwitch={onSwitch} />);
    fireEvent.click(screen.getByTestId("clinic-switcher-toggle"));
    fireEvent.click(screen.getByRole("menuitem", { name: "عيادة الشفاء" }));
    expect(onSwitch).toHaveBeenCalledWith("m2");
  });
});

describe("the patient search", () => {
  test("asks the existing search, lists the patients, and a choice opens the patient", async () => {
    permissions = { "patients.write": "full" };
    const navigate = vi.fn();
    inLocale(<PatientSearch onNavigate={navigate} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "سلمى" } });
    const result = await screen.findByRole("option", { name: /سلمى طارق/ });
    expect(api.mock.calls.some(([path]) => String(path).startsWith(`/api/patients?q=${encodeURIComponent("سلمى")}`))).toBe(true);
    fireEvent.click(result);
    expect(navigate).toHaveBeenCalledWith("/patients/p-1");
  });

  test("is not shown to someone who may not search", async () => {
    permissions = { "patients.write": "none" };
    inLocale(<PatientSearch onNavigate={() => {}} />);
    await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
  });
});
