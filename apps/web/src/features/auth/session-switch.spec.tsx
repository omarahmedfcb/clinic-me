// QA 2026-11-28 B2: switching clinics never carries the previous clinic's branch into /auth/me, and the screen follows the token.
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { SessionProvider, useSession, type CurrentUser } from "./session.tsx";

const NILE = { tenantId: "t-nile", membershipId: "m-nile", branches: [{ id: "n1", name: "N1", nameEn: null, isDefault: true }, { id: "n2", name: "N2", nameEn: null, isDefault: false }] };
const SHIFA = { tenantId: "t-shifa", membershipId: "m-shifa", branches: [{ id: "s1", name: "S1", nameEn: null, isDefault: true }, { id: "s2", name: "S2", nameEn: null, isDefault: false }] };
const CLINICS = { "token-nile": NILE, "token-shifa": SHIFA } as const;

const meFor = (clinic: typeof NILE): CurrentUser => ({
  user: { id: "u1", fullName: "Dina", phoneE164: "+201001234567", email: null, locale: null },
  membershipId: clinic.membershipId,
  tenantId: clinic.tenantId,
  currency: "EGP",
  role: "DOCTOR",
  memberships: [NILE, SHIFA].map((c) => ({ membershipId: c.membershipId, tenantId: c.tenantId, tenantName: c.tenantId, tenantSlug: c.tenantId, role: "DOCTOR" })),
  permissions: {},
  branches: clinic.branches,
  isMultiBranch: true,
});

/** The API's own rule: a branch the token's clinic does not have is not found. */
function server() {
  const meCalls: { token: string; branch: string | undefined; status: number }[] = [];
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const token = (headers["authorization"] ?? "").replace("Bearer ", "") as keyof typeof CLINICS;
    if (path === "/api/auth/switch-tenant") {
      const { membershipId } = JSON.parse(String(init?.body)) as { membershipId: string };
      return Response.json({ accessToken: membershipId === NILE.membershipId ? "token-nile" : "token-shifa" });
    }
    if (path === "/api/auth/me") {
      const clinic = CLINICS[token];
      const branch = headers["x-branch-id"];
      const status = branch !== undefined && !clinic.branches.some((b) => b.id === branch) ? 404 : 200;
      meCalls.push({ token, branch, status });
      return status === 404 ? Response.json({ code: "NOT_FOUND", params: { resource: "branch" } }, { status: 404 }) : Response.json(meFor(clinic));
    }
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return { meCalls };
}

let session: ReturnType<typeof useSession>;
function Probe() {
  session = useSession();
  return <p data-testid="state">{`${session.me.tenantId}|${session.selectedBranchId}`}</p>;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("switching clinics", () => {
  test("Nile → Shifa → Nile: each /auth/me names only its own clinic's branch, and the screen ends on Nile's remembered branch", async () => {
    const { meCalls } = server();
    render(<SessionProvider initialToken="token-nile" initialMe={meFor(NILE)} onSignedOut={() => {}}><Probe /></SessionProvider>);
    act(() => session.selectBranch("n2"));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("t-nile|n2"));

    await act(async () => { expect(await session.switchTenant(SHIFA.membershipId)).toBe(true); });
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("t-shifa|s1"));
    act(() => session.selectBranch("s2"));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("t-shifa|s2"));

    await act(async () => { expect(await session.switchTenant(NILE.membershipId)).toBe(true); });
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("t-nile|n2"));

    expect(meCalls.filter((call) => call.status !== 200)).toEqual([]);
    for (const call of meCalls) {
      if (call.branch !== undefined) expect(CLINICS[call.token as keyof typeof CLINICS].branches.map((b) => b.id)).toContain(call.branch);
    }
  });
});
