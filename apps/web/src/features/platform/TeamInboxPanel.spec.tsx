// G2c, the console's side: the inbox opens on what needs a reply, a filter asks the server for its state, the team's reply and
// its file go to that thread, closing returns to the list, and a failed read is never shown as an empty inbox.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { TeamInboxPanel } from "./TeamInboxPanel.tsx";

const TENANT = "11111111-1111-4111-8111-111111111111";
const THREAD = { id: "t1", tenantId: TENANT, clinicName: "Nile", state: "NEW", startedBy: "CLINIC", messages: 1, lastMessageAt: "2026-11-07T09:00:00Z", lastBody: "Please renew our plan.", answeredByName: null, createdAt: "2026-11-07T09:00:00Z" };
const MESSAGES = [{ id: "c1", side: "CLINIC", authorName: "Mona", body: "Please renew our plan.", createdAt: "2026-11-07T09:00:00Z" }];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPanel(handler: (url: string, init?: RequestInit) => Response | undefined = () => undefined, onOpenClinic = vi.fn()) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url);
    return handler(path, init)
      ?? (path.startsWith("/api/platform/team-threads?") || path === "/api/platform/team-threads" ? json({ threads: [THREAD] })
        : path.endsWith("/t1/messages") && init?.method === "POST" ? json({ id: "x1" }, 201)
        : path.endsWith("/t1/messages") ? json({ messages: MESSAGES })
        : path.endsWith("/t1/files") ? json({ attachments: [] })
        : path.endsWith("/t1/close") ? new Response(null, { status: 204 })
        : json({ id: "f1" }, 201));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<LocaleProvider><TeamInboxPanel onOpenClinic={onOpenClinic} /></LocaleProvider>);
  return fetchMock;
}

const posts = (fetchMock: ReturnType<typeof renderPanel>) => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([url]) => String(url));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the console's clinic conversations", () => {
  test("opens on the threads that need a reply, and a filter asks the server for that state", async () => {
    const fetchMock = renderPanel();
    await screen.findByTestId("team-inbox-t1");
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "/api/platform/team-threads?state=NEW")).toBe(true);
    fireEvent.click(screen.getByTestId("team-filter-ALL"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url) === "/api/platform/team-threads")).toBe(true));
  });

  test("the team's reply and its file go to that thread, under a box that says no patient data", async () => {
    const fetchMock = renderPanel();
    fireEvent.click(await screen.findByTestId("team-inbox-t1"));
    expect(await screen.findByTestId("team-reply-no-patient-data")).toBeTruthy();
    fireEvent.change(screen.getByTestId("team-reply-body"), { target: { value: "Renewed until December." } });
    fireEvent.change(screen.getByTestId("team-reply-files"), { target: { files: [new File([new Uint8Array(8)], "receipt.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByTestId("team-reply-send"));
    await waitFor(() => expect(posts(fetchMock)).toContain("/api/platform/team-threads/t1/messages/x1/files"));
    expect(posts(fetchMock)).toContain("/api/platform/team-threads/t1/messages");
  });

  test("closing posts the close and returns to the list", async () => {
    const fetchMock = renderPanel();
    fireEvent.click(await screen.findByTestId("team-inbox-t1"));
    fireEvent.click(await screen.findByTestId("team-inbox-close"));
    await screen.findByTestId("team-inbox-t1");
    expect(posts(fetchMock)).toContain("/api/platform/team-threads/t1/close");
  });

  test("a failed read says so, never an empty inbox", async () => {
    renderPanel((path) => (path.startsWith("/api/platform/team-threads") ? json({}, 500) : undefined));
    await screen.findByTestId("team-inbox-failed");
    expect(screen.queryByTestId("team-inbox-empty")).toBeNull();
  });
});
