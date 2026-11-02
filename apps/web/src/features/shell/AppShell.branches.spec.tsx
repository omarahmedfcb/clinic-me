// Branches step 7 (BRANCHES-DESIGN.md §5–6): a single-branch clinic's shell shows no branch string and no picker and sends no
// X-Branch-Id; a multi-branch clinic's picker names the branch on every request, and switching makes the screen read again.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { AppShell } from "./AppShell.tsx";

const MAADI = { id: "11111111-1111-4111-8111-111111111111", name: "فرع المعادي", nameEn: "Maadi", isDefault: true };
const ZAMALEK = { id: "22222222-2222-4222-8222-222222222222", name: "فرع الزمالك", nameEn: "Zamalek", isDefault: false };

const base: CurrentUser = {
  user: { id: "u1", fullName: "منى", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1",
  tenantId: "t1",
  currency: "EGP",
  role: "RECEPTIONIST",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "RECEPTIONIST" }],
  permissions: { "appointments.read": "full" },
};

function renderShell(me: CurrentUser) {
  const bodies: Record<string, unknown> = {
    "/api/auth/me": me,
    "/api/whatsapp/connection": { connection: null },
    "/api/notifications/count": { unread: 0, latestId: null },
  };
  const fetchMock = vi.fn(async (path: string, _init?: RequestInit) =>
    new Response(JSON.stringify(bodies[path] ?? []), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  window.history.pushState({}, "", "/day");
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={me} onSignedOut={() => {}}>
        <AppShell />
      </SessionProvider>
    </LocaleProvider>,
  );
  const branchHeaders = () => fetchMock.mock.calls.map((call) => ((call as unknown[])[1] as RequestInit | undefined)?.headers as Record<string, string> | undefined).map((h) => h?.["x-branch-id"]);
  return { fetchMock, branchHeaders };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the branch picker in the shell", () => {
  test("a single-branch clinic shows no branch string, no picker, and names no branch on any request", async () => {
    const { fetchMock, branchHeaders } = renderShell({ ...base, branches: [MAADI], isMultiBranch: false });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("branch-picker")).toBeNull();
    expect(document.body.textContent).not.toContain(MAADI.name);
    expect(document.body.textContent).not.toContain("الفرع");
    expect(branchHeaders().every((h) => h === undefined)).toBe(true);
  });

  test("a multi-branch clinic names the selected branch on every request, and switching reads the screen again", async () => {
    const { fetchMock, branchHeaders } = renderShell({ ...base, branches: [MAADI, ZAMALEK], isMultiBranch: true });
    const picker = (await screen.findAllByTestId("branch-picker"))[0]!;
    expect(picker.textContent).toContain(MAADI.name);
    const zamalek = () => within(screen.getAllByTestId("branch-picker")[0]!).getByText(ZAMALEK.name).closest("button")!;
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(branchHeaders().every((h) => h === MAADI.id)).toBe(true);

    const before = fetchMock.mock.calls.length;
    fireEvent.click(zamalek());
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
    expect(branchHeaders().slice(before).every((h) => h === ZAMALEK.id)).toBe(true);
    const pressed = within(screen.getAllByTestId("branch-picker")[0]!).getByText(ZAMALEK.name).closest("button")!;
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    expect(window.localStorage.getItem("clinic-os.branch.m1")).toBe(ZAMALEK.id);
  });

  test("a suspended branch stays in the picker, marked, and selecting it makes the screens read-only (Q9)", async () => {
    const HELIO = { id: "44444444-4444-4444-8444-444444444444", name: "فرع مصر الجديدة", nameEn: "Heliopolis", isDefault: false, status: "SUSPENDED" as const };
    const me: CurrentUser = { ...base, branches: [MAADI, HELIO], isMultiBranch: true };
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
      const branch = (init?.headers as Record<string, string> | undefined)?.["x-branch-id"];
      const body = path === "/api/auth/me" ? { ...me, branchReadOnly: branch === HELIO.id }
        : path === "/api/whatsapp/connection" ? { connection: null } : path === "/api/notifications/count" ? { unread: 0, latestId: null } : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    window.history.pushState({}, "", "/day");
    render(<LocaleProvider><SessionProvider initialToken="token" initialMe={me} onSignedOut={() => {}}><AppShell /></SessionProvider></LocaleProvider>);
    expect(await screen.findByTestId(`branch-suspended-${HELIO.id}`)).toBeTruthy();
    expect(screen.queryByTestId("branch-read-only")).toBeNull();
    fireEvent.click(within(screen.getAllByTestId("branch-picker")[0]!).getByText(HELIO.name).closest("button")!);
    expect(await screen.findByTestId("branch-read-only")).toBeTruthy();
  });

  test("a remembered branch no longer allowed falls back to the default", async () => {
    window.localStorage.setItem("clinic-os.branch.m1", "33333333-3333-4333-8333-333333333333");
    const { fetchMock, branchHeaders } = renderShell({ ...base, branches: [ZAMALEK, MAADI], isMultiBranch: true });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(branchHeaders().every((h) => h === MAADI.id)).toBe(true);
  });
});
