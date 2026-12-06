// DESIGN-SYSTEM.md v2 stage 3b: the users and doctors lists as banded tables under a Cairo title, each person's avatar at row size,
// the status as a pill, the person drawer opening on who it is, and an empty doctors list offering «add» only to who may add.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { DoctorsPage } from "../doctors/DoctorsPage.tsx";
import { StaffPage } from "./StaffPage.tsx";

const me = (manage: "full" | "none"): CurrentUser => ({
  user: { id: "u1", fullName: "Amina", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "users.manage": manage },
});
const MEMBER = {
  membershipId: "m2", userId: "u2", fullName: "Mona Saeed", phoneE164: "+201111111111", role: "RECEPTIONIST", status: "SUSPENDED",
  lastLoginAt: null, mustChangePassword: false, canResetPassword: true, doctorId: null, hasPhoto: false, isHumanSupport: true,
};
const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

function renderWith(page: React.ReactNode, user: CurrentUser, routes: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => json(routes[new URL(input, "http://x").pathname] ?? [])));
  render(<LocaleProvider><SessionProvider initialToken="token" initialMe={user} onSignedOut={() => {}}>{page}</SessionProvider></LocaleProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("users and doctors in the v2 language (stage 3b)", () => {
  test("«المستخدمون» is a Cairo title over a banded table; each row has its avatar at row size and its status as a pill", async () => {
    renderWith(<StaffPage />, me("full"), { "/api/staff": [MEMBER] });
    await screen.findByTestId("staff-page");
    expect(screen.getByRole("heading", { level: 1, name: t("staff.title") }).className).toContain("font-heading");
    const table = within(screen.getByTestId("staff-list")).getByRole("table");
    expect(table.querySelector("thead tr")?.className).toContain("bg-surface-sunken");
    expect(within(table).getByTestId("avatar-initials").className).toContain("h-9");
    expect(screen.getByTestId("status-pill-m2").textContent).toBe(t("staff.suspended"));
  });

  test("the person drawer opens on who it is: the avatar, the name and the role", async () => {
    renderWith(<StaffPage />, me("full"), { "/api/staff": [MEMBER] });
    fireEvent.click(await screen.findByTestId("edit-m2"));
    const heading = await screen.findByTestId("person-heading");
    expect(heading.textContent).toContain("Mona Saeed");
    expect(within(heading).getByTestId("avatar-initials")).toBeTruthy();
  });

  test("an empty doctors list offers «add» to someone who manages users, and nothing to someone who reads", async () => {
    renderWith(<DoctorsPage />, me("full"), { "/api/doctors": [] });
    const page = await screen.findByTestId("doctors-page");
    expect(within(page).getByRole("heading", { name: t("doctors.title") }).className).toContain("font-heading");
    expect(within(screen.getByTestId("doctors-list")).getByRole("button", { name: t("doctors.add.action") })).toBeTruthy();
    cleanup();
    renderWith(<DoctorsPage />, me("none"), { "/api/doctors": [] });
    await screen.findByTestId("doctors-page");
    expect(screen.queryAllByRole("button", { name: t("doctors.add.action") })).toHaveLength(0);
  });
});
