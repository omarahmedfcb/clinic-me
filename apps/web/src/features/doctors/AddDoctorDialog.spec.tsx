// Release D: the add-doctor dialog's "this admin is also a doctor" path, and reception shown but not choosable.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { AddDoctorDialog } from "./AddDoctorDialog.tsx";

const ME: CurrentUser = {
  user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "users.manage": "full" },
};

const member = (membershipId: string, role: string) => ({ membershipId, userId: `u-${membershipId}`, fullName: `Person ${membershipId}`, email: null, phoneE164: "+201111111111", role, status: "ACTIVE", hasDoctorRecord: false });

function renderDialog() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([member("a", "ADMIN"), member("r", "RECEPTIONIST"), member("d", "DOCTOR")]), { status: 200, headers: { "content-type": "application/json" } })));
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <AddDoctorDialog open onOpenChange={() => {}} onCreated={() => {}} />
      </SessionProvider>
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("adding a doctor (release D)", () => {
  test("reception is listed but cannot be chosen; an admin and a doctor can", async () => {
    renderDialog();
    const option = async (value: string) => (await screen.findByRole("option", { name: new RegExp(`Person ${value}`) })) as HTMLOptionElement;
    expect((await option("r")).disabled).toBe(true);
    expect((await option("a")).disabled).toBe(false);
    expect((await option("d")).disabled).toBe(false);
  });

  test("choosing an admin says they keep the administration and become a doctor for their own patients", async () => {
    renderDialog();
    await screen.findByRole("option", { name: /Person a/ });
    expect(screen.queryByTestId("admin-also-doctor")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "a" } });
    expect(screen.getByTestId("admin-also-doctor").textContent?.length ?? 0).toBeGreaterThan(20);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "d" } });
    expect(screen.queryByTestId("admin-also-doctor")).toBeNull();
  });
});
