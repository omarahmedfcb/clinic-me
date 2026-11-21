// OFFLINE-ASSESSMENT §6 (ruled 2026-11-21): the line drops mid-save after the server took the write, and returns; the text is never lost,
// the save is resent under its own key and answered once, the next save waits its turn, and the banner shows and clears by itself.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { LocaleProvider } from "../i18n/locale-context.tsx";
import { t } from "../i18n/strings.ts";
import { SessionProvider, useSession, type CurrentUser } from "../features/auth/session.tsx";
import { NetworkBanner } from "../features/shell/NetworkBanner.tsx";
import { resetSavers, saverFor, saveStateOf } from "../features/visits/draft-autosave.ts";
import { connectionState, resetConnection } from "./connection.ts";

const ME: CurrentUser = {
  user: { id: "u1", fullName: "منى سالم", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR", memberships: [], permissions: {},
};
const DRAFT = "/api/appointments/a1/visit/draft/v1";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A server that applies each Idempotency-Key once and replays its answer, as the API's interceptor does. */
function server() {
  let lineUp = true;
  let revision = 0;
  let dropNextResponse = false;
  let refreshDown = false;
  let expireNextToken = false;
  const answered = new Map<string, unknown>();
  const received: Array<{ key: string | null; body: Record<string, unknown> }> = [];
  const applied: string[] = [];
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (!lineUp) throw new TypeError("Failed to fetch");
    if (path === "/api/health") return json({ status: "ok" });
    if (path === "/api/auth/refresh") {
      if (refreshDown) throw new TypeError("Failed to fetch");
      return json({ accessToken: "fresh" });
    }
    if (path === "/api/auth/me") return json(ME);
    if (path === DRAFT) {
      const headers = (init.headers ?? {}) as Record<string, string>;
      if (expireNextToken) { expireNextToken = false; return json({ code: "UNAUTHENTICATED" }, 401); }
      const key = headers["idempotency-key"] ?? null;
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      received.push({ key, body });
      let answer = key === null ? undefined : answered.get(key);
      if (answer === undefined) {
        if (body["expectedRevision"] !== revision) return json({ code: "STALE", params: { revision } }, 409);
        revision += 1;
        applied.push(String(key));
        answer = { id: "v1", revision };
        if (key !== null) answered.set(key, answer);
      }
      if (dropNextResponse) { dropNextResponse = false; lineUp = false; throw new TypeError("Failed to fetch"); }
      return json(answer);
    }
    return json([]);
  });
  return {
    fetchMock, received, applied,
    dropMidSave: () => { dropNextResponse = true; },
    restore: () => { lineUp = true; refreshDown = false; },
    cut: () => { lineUp = false; },
    refreshFailsWhileDown: () => { refreshDown = true; },
    expireToken: () => { expireNextToken = true; },
  };
}

let captured: ((path: string, init?: RequestInit) => Promise<Response>) | null = null;
function Capture() {
  const { authFetch } = useSession();
  useEffect(() => { captured = authFetch; }, [authFetch]);
  return null;
}
const onSignedOut = vi.fn();
function mount() {
  render(
    <LocaleProvider>
      <NetworkBanner />
      <SessionProvider initialToken="t" initialMe={ME} onSignedOut={onSignedOut}><Capture /></SessionProvider>
    </LocaleProvider>,
  );
}
const saver = () => saverFor("v1", { authFetch: captured!, appointmentId: "a1", delayMs: 0 });
const lineReturns = (api: ReturnType<typeof server>) => act(async () => { api.restore(); window.dispatchEvent(new Event("online")); });

beforeEach(() => { resetConnection(); resetSavers(); captured = null; onSignedOut.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("connection loss", () => {
  test("dropped mid-save and restored: the text is resent under the same key, written once, and the next save waits its turn", async () => {
    const api = server();
    vi.stubGlobal("fetch", api.fetchMock);
    mount();
    await waitFor(() => expect(captured).not.toBeNull());

    api.dropMidSave();
    saver().queue({ complaint: "ألم في الصدر منذ يومين" });
    const first = saver().flush();
    await waitFor(() => expect(connectionState().online).toBe(false));
    expect(screen.getByTestId("network-banner").textContent).toContain(t("network.lost"));
    expect(saveStateOf("v1")?.kind).toBe("saving");

    saver().queue({ diagnosis: "التهاب في جدار الصدر" });
    const second = saver().flush();
    await lineReturns(api);
    await act(async () => { await first; await second; });

    const keys = api.received.map((request) => request.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(api.applied).toHaveLength(2);
    expect(api.received[2]?.body).toMatchObject({ expectedRevision: 1, diagnosis: "التهاب في جدار الصدر" });
    expect(api.received[0]?.body).toMatchObject({ complaint: "ألم في الصدر منذ يومين" });
    expect(saveStateOf("v1")?.kind).toBe("saved");
    await waitFor(() => expect(screen.queryByTestId("network-banner")).toBeNull());
  });

  test("a read during the outage fails as before and raises the banner; the line coming back clears it", async () => {
    const api = server();
    vi.stubGlobal("fetch", api.fetchMock);
    mount();
    await waitFor(() => expect(captured).not.toBeNull());
    api.cut();
    await expect(captured!("/api/queue/today")).rejects.toBeInstanceOf(TypeError);
    expect(await screen.findByTestId("network-banner")).not.toBeNull();
    await lineReturns(api);
    await waitFor(() => expect(screen.queryByTestId("network-banner")).toBeNull());
  });

  test("a token that expires during the outage refreshes when the line returns; nobody is signed out", async () => {
    const api = server();
    vi.stubGlobal("fetch", api.fetchMock);
    mount();
    await waitFor(() => expect(captured).not.toBeNull());
    api.expireToken();
    api.refreshFailsWhileDown();
    saver().queue({ treatmentPlan: "متابعة بعد أسبوع" });
    const saving = saver().flush();
    await waitFor(() => expect(connectionState().online).toBe(false));
    await lineReturns(api);
    await act(async () => { await saving; });
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(api.applied).toHaveLength(1);
    expect(saveStateOf("v1")?.kind).toBe("saved");
  });

  test("the banner follows the browser's own offline event too", async () => {
    vi.stubGlobal("fetch", server().fetchMock);
    mount();
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(await screen.findByTestId("network-banner")).not.toBeNull();
  });
});
