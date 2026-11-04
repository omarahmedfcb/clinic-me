// Step 8 C: the notice bar shows only while something is unread and opens the inbox; the inbox marks one message read, for this
// admin, and says when; a failed load says so instead of "no messages".
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { OperatorInboxPage } from "./OperatorInboxPage.tsx";
import { OperatorNoticeBar } from "./OperatorNoticeBar.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const wrap = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);

afterEach(cleanup);

describe("the operator's notice bar", () => {
  test("is absent with nothing unread, and opens the inbox when something is", async () => {
    const quiet = vi.fn(async () => json({ unread: 0 }));
    wrap(<OperatorNoticeBar authFetch={quiet} onOpen={() => {}} />);
    await waitFor(() => expect(quiet).toHaveBeenCalled());
    expect(screen.queryByTestId("operator-notice-bar")).toBeNull();
    cleanup();

    const onOpen = vi.fn();
    wrap(<OperatorNoticeBar authFetch={vi.fn(async () => json({ unread: 2 }))} onOpen={onOpen} />);
    expect((await screen.findByTestId("operator-notice-bar")).textContent).toContain("2");
    fireEvent.click(screen.getByTestId("operator-notice-open"));
    expect(onOpen).toHaveBeenCalled();
  });
});

describe("the operator's messages in the clinic", () => {
  test("marking one read posts that message's id, then shows when it was read", async () => {
    let read = false;
    const authFetch = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        read = true;
        return json({ read: true });
      }
      return json({ messages: [{ id: "m1", body: "Maintenance tonight at 02:00.", sentAt: "2026-11-01T10:00:00Z", readAt: read ? "2026-11-01T11:00:00Z" : null }], unread: read ? 0 : 1 });
    });
    const onChanged = vi.fn();
    wrap(<OperatorInboxPage authFetch={authFetch} onChanged={onChanged} />);
    fireEvent.click(await screen.findByTestId("operator-message-read-m1"));
    await screen.findByTestId("operator-message-was-read-m1");
    expect(authFetch.mock.calls.some(([path, init]) => path === "/api/operator-messages/m1/read" && init?.method === "POST")).toBe(true);
    expect(onChanged).toHaveBeenCalled();
  });

  test("a failed load says so, never 'no messages'", async () => {
    wrap(<OperatorInboxPage authFetch={vi.fn(async () => json({}, 500))} />);
    await screen.findByTestId("operator-inbox-failed");
    expect(screen.queryByText(/No messages|لا توجد رسائل/)).toBeNull();
  });
});
