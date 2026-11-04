// Ruled 2026-11-03: the console shows a deploy's unconfirmed report with what it names, and confirming posts that commit; a
// confirmed report, or none, shows nothing.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SubscriptionPassPanel } from "./SubscriptionPassPanel.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const report = (confirmedAt: string | null) => ({
  deployedCommit: "abc123def4567890", reportedAt: "2026-11-03T10:00:00Z", report: { wouldSuspend: ["Nile Clinic"], wouldPause: [], wouldResume: [] },
  confirmedAt, confirmedByName: null, confirmedVia: null,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the subscription pass report in the console", () => {
  test("an unconfirmed report names what it would do, and confirming posts that commit", async () => {
    let confirmed = false;
    const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        confirmed = true;
        return json({ confirmed: true });
      }
      return json({ reports: [report(confirmed ? "2026-11-03T10:05:00Z" : null)] });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<LocaleProvider><SubscriptionPassPanel /></LocaleProvider>);
    expect((await screen.findByTestId("pass-wouldSuspend")).textContent).toContain("Nile Clinic");
    fireEvent.click(screen.getByTestId("pass-confirm-abc123def4567890"));
    await waitFor(() => expect(screen.queryByTestId("subscription-pass-panel")).toBeNull());
    expect(fetchMock.mock.calls.some(([path, init]) => String(path).includes("/platform/subscription-pass/abc123def4567890/confirm") && init?.method === "POST")).toBe(true);
  });

  test("a confirmed report shows nothing", async () => {
    const fetchMock = vi.fn(async () => json({ reports: [report("2026-11-03T10:05:00Z")] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<LocaleProvider><SubscriptionPassPanel /></LocaleProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("subscription-pass-panel")).toBeNull();
  });
});
