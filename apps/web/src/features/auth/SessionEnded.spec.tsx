// Ruled 2026-11-08: a session that cannot be refreshed ends as "expired", and the login page says so in one line; a
// deliberate sign-out ends without it.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { LoginPage } from "./LoginPage.tsx";
import { SessionProvider, useSession, type CurrentUser } from "./session.tsx";

const me: CurrentUser = {
  user: { id: "u1", fullName: "منى", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1",
  tenantId: "t1",
  currency: "EGP",
  role: "ADMIN",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "ADMIN" }],
  permissions: {},
};

function Probe() {
  const { authFetch, logout } = useSession();
  return (
    <>
      <button type="button" onClick={() => void authFetch("/api/operator-messages")}>read</button>
      <button type="button" onClick={() => void logout()}>leave</button>
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the clinic app's session", () => {
  test("a 401 the refresh cannot cure ends the session as expired", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const onSignedOut = vi.fn();
    render(<LocaleProvider><SessionProvider initialToken="old" initialMe={me} onSignedOut={onSignedOut}><Probe /></SessionProvider></LocaleProvider>);
    fireEvent.click(screen.getByText("read"));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledWith(true));
  });

  test("signing out on purpose ends it without the expired line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    const onSignedOut = vi.fn();
    render(<LocaleProvider><SessionProvider initialToken="old" initialMe={me} onSignedOut={onSignedOut}><Probe /></SessionProvider></LocaleProvider>);
    fireEvent.click(screen.getByText("leave"));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledWith(false));
  });

  test("the login page says the session ended only when it did", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    render(<LocaleProvider><LoginPage onSignedIn={() => {}} onMustChangePassword={() => {}} sessionEnded /></LocaleProvider>);
    expect(screen.getByTestId("login-session-ended").textContent).toMatch(/انتهت جلستك|session ended/);
    cleanup();
    render(<LocaleProvider><LoginPage onSignedIn={() => {}} onMustChangePassword={() => {}} /></LocaleProvider>);
    expect(screen.queryByTestId("login-session-ended")).toBeNull();
  });
});
