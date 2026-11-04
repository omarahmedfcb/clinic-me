// From #204: the handoff banner is absent with no paused chat, and with two it offers to return all, posting the clinic-wide route.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { HandoffBanner } from "./HandoffBanner.tsx";

const ME: CurrentUser = {
  user: { id: "u1", fullName: "Desk", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "RECEPTIONIST", memberships: [], permissions: { "appointments.read": "full" },
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const chat = (id: string) => ({ conversationId: id, phone: "+201111111111", pausedUntil: "2026-11-03T12:00:00Z" });

function renderBanner(items: unknown[]) {
  const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => (init?.method === "POST" ? json({ resumed: items.length }) : json({ items })));
  vi.stubGlobal("fetch", fetchMock);
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <HandoffBanner />
      </SessionProvider>
    </LocaleProvider>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the handoff banner", () => {
  test("is absent when no chat is paused", async () => {
    const fetchMock = renderBanner([]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("handoff-banner")).toBeNull();
  });

  test("with two paused chats, returning all posts the clinic-wide route", async () => {
    const fetchMock = renderBanner([chat("c1"), chat("c2")]);
    await screen.findByTestId("handoff-banner");
    fireEvent.click(screen.getByRole("button", { name: /Return all|أعِد المساعد لكل/ }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([path, init]) => String(path).endsWith("/api/whatsapp/handoffs/resume-all") && init?.method === "POST")).toBe(true),
    );
  });
});
