// Step 9 B: the console's messages tab. A failed read is not an empty history; one clinic gets its tenantId, "all" sends
// none and asks first; over 4,000 characters cannot be sent; each admin's read state is shown from the server's answer.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { OperatorMessagesPanel } from "./OperatorMessagesPanel.tsx";
import type { Clinic } from "./platform-api.ts";

const TENANT = "11111111-1111-4111-8111-111111111111";
const CLINIC = { tenantId: TENANT, name: "Nile" } as Clinic;
const MESSAGE = {
  id: "44444444-4444-4444-8444-444444444444", audience: "ONE_CLINIC", targetTenantId: TENANT, targetClinicName: "Nile", body: "Maintenance tonight.",
  senderName: "Operator", createdAt: "2026-06-01T10:00:00.000Z", clinics: 1, recipients: 2, reads: 1,
};
const RECIPIENTS = [
  { id: "r1", tenantId: TENANT, clinicName: "Nile", adminName: "Mona", sentAt: "2026-06-01T10:00:00.000Z", readAt: "2026-06-01T11:00:00.000Z" },
  { id: "r2", tenantId: TENANT, clinicName: "Nile", adminName: "Omar", sentAt: "2026-06-01T10:00:00.000Z", readAt: null },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPanel(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(String(url), init));
  vi.stubGlobal("fetch", fetchMock);
  render(<LocaleProvider><OperatorMessagesPanel clinics={[CLINIC]} /></LocaleProvider>);
  return fetchMock;
}

const standard = (url: string, init?: RequestInit): Response =>
  init?.method === "POST" ? json({ id: "new", clinics: 1, recipients: 2 }, 201)
  : url.endsWith("/platform/messages") ? json({ messages: [MESSAGE] })
  : url.endsWith(`/platform/messages/${MESSAGE.id}/recipients`) ? json({ recipients: RECIPIENTS })
  : json({}, 404);

const posts = (fetchMock: ReturnType<typeof renderPanel>) => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the console's operator messages", () => {
  test("a failed history read says so instead of showing an empty history", async () => {
    renderPanel(() => json({}, 500));
    expect(await screen.findByTestId("messages-failed")).toBeTruthy();
    expect(screen.queryByTestId("message-history")).toBeNull();
  });

  test("to one clinic: the body and that clinic's tenantId are sent, and the delivery count is reported", async () => {
    const fetchMock = renderPanel(standard);
    fireEvent.change(await screen.findByTestId("message-target"), { target: { value: TENANT } });
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "Maintenance at 02:00." } });
    fireEvent.click(screen.getByTestId("message-send"));
    await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
    expect(JSON.parse(String(posts(fetchMock)[0]![1]!.body))).toEqual({ body: "Maintenance at 02:00.", tenantId: TENANT });
    expect((await screen.findByTestId("message-sent")).textContent).toContain("2");
  });

  test("to every clinic: nothing is sent until the operator confirms, and no tenantId is sent", async () => {
    const fetchMock = renderPanel(standard);
    fireEvent.change(await screen.findByTestId("message-target"), { target: { value: "ALL" } });
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "New feature." } });
    fireEvent.click(screen.getByTestId("message-send"));
    expect(screen.getByTestId("message-confirm-all")).toBeTruthy();
    expect(posts(fetchMock)).toHaveLength(0);
    fireEvent.click(screen.getByTestId("message-send-all"));
    await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
    expect(JSON.parse(String(posts(fetchMock)[0]![1]!.body))).toEqual({ body: "New feature." });
  });

  test("a message over 4,000 characters cannot be sent", async () => {
    renderPanel(standard);
    fireEvent.change(await screen.findByTestId("message-target"), { target: { value: TENANT } });
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "x".repeat(4001) } });
    expect((screen.getByTestId("message-send") as HTMLButtonElement).disabled).toBe(true);
  });

  test("each admin's copy shows read or unread, as the server says", async () => {
    renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`message-recipients-${MESSAGE.id}`));
    expect((await screen.findByTestId("recipient-r1")).textContent).toContain("Mona");
    expect(screen.getByTestId("recipient-r1").querySelector(".text-success")).not.toBeNull();
    expect(screen.getByTestId("recipient-r2").querySelector(".text-warning")).not.toBeNull();
  });
});
