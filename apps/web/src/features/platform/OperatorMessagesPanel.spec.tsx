// Step 9 B and G2: the console's messages tab. A failed read is not an empty history; clinics are chosen with G1b's filters
// and checkboxes, the choice is counted and confirmed in one line naming the count, and each chosen clinic gets its own message.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { OperatorMessagesPanel } from "./OperatorMessagesPanel.tsx";

const NILE = "11111111-1111-4111-8111-111111111111";
const DELTA = "22222222-2222-4222-8222-222222222222";
const SINAI = "33333333-3333-4333-8333-333333333333";
const row = (tenantId: string, name: string, status = "ACTIVE") => ({
  tenantId, name, status, subscription: { state: "RUNNING", startsOn: null, endsOn: null }, size: { package: 1, maxDoctors: 3, activeDoctors: 1 },
  lastActivity: null, whatsappEnabled: false, whatsappConnected: false, activeBranches: 1, specialties: [], city: null, accountOwner: null,
});
const MESSAGE = {
  id: "44444444-4444-4444-8444-444444444444", audience: "ONE_CLINIC", targetTenantId: NILE, targetClinicName: "Nile", body: "Maintenance tonight.",
  senderName: "Operator", createdAt: "2026-06-01T10:00:00.000Z", clinics: 1, recipients: 2, reads: 1,
  files: [{ id: "f9", fileName: "schedule.pdf", contentType: "application/pdf", sizeBytes: 2048 }],
};
const RECIPIENTS = [
  { id: "r1", tenantId: NILE, clinicName: "Nile", adminName: "Mona", sentAt: "2026-06-01T10:00:00.000Z", readAt: "2026-06-01T11:00:00.000Z" },
  { id: "r2", tenantId: NILE, clinicName: "Nile", adminName: "Omar", sentAt: "2026-06-01T10:00:00.000Z", readAt: null },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPanel(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(String(url), init));
  vi.stubGlobal("fetch", fetchMock);
  render(<LocaleProvider><OperatorMessagesPanel /></LocaleProvider>);
  return fetchMock;
}

const standard = (url: string, init?: RequestInit): Response =>
  init?.method === "POST" && url.includes("/batches/") ? json({ id: "f1", fileName: "prices.png", clinics: 2 }, 201)
  : init?.method === "POST" ? json({ batchId: "b1", messages: 2, clinics: 2, recipients: 3 }, 201)
  : url.endsWith("/platform/messages/files/f9/content") ? new Response(new Blob(["png"]), { status: 200 })
  : url.includes("/platform/clinic-list?status=SUSPENDED") ? json({ count: 1, clinics: [row(SINAI, "Sinai", "SUSPENDED")] })
  : url.includes("/platform/clinic-list") ? json({ count: 3, clinics: [row(NILE, "Nile"), row(DELTA, "Delta"), row(SINAI, "Sinai", "SUSPENDED")] })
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
    renderPanel((url) => (url.includes("/platform/clinic-list") ? json({ count: 0, clinics: [] }) : json({}, 500)));
    expect(await screen.findByTestId("messages-failed")).toBeTruthy();
    expect(screen.queryByTestId("message-history")).toBeNull();
  });

  test("two chosen clinics: nothing is sent before a one-line confirmation naming 2, then one request carrying both", async () => {
    const fetchMock = renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`pick-${NILE}`));
    fireEvent.click(screen.getByTestId(`pick-${DELTA}`));
    expect(screen.getByTestId("picker-count").textContent).toContain("2");
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "Renewal reminder." } });
    fireEvent.click(screen.getByTestId("message-send"));
    expect(screen.getByTestId("message-confirm").textContent).toContain("2");
    expect(posts(fetchMock)).toHaveLength(0);
    fireEvent.click(screen.getByTestId("message-confirm-send"));
    await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
    expect(String(posts(fetchMock)[0]![0])).toBe("/api/platform/messages/to-clinics");
    expect(JSON.parse(String(posts(fetchMock)[0]![1]!.body))).toEqual({ body: "Renewal reminder.", tenantIds: [NILE, DELTA] });
    expect((await screen.findByTestId("message-sent")).textContent).toContain("3");
  });

  test("a filter asks the server with that filter, and a clinic already chosen stays chosen", async () => {
    const fetchMock = renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`pick-${NILE}`));
    fireEvent.change(screen.getByTestId("picker-filter-status"), { target: { value: "SUSPENDED" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/platform/clinic-list?status=SUSPENDED"))).toBe(true));
    await waitFor(() => expect(screen.queryByTestId(`pick-${NILE}`)).toBeNull());
    expect(screen.getByTestId("picker-count").textContent).toContain("1");
    fireEvent.click(screen.getByTestId("picker-clear"));
    expect(screen.getByTestId("picker-count").textContent).toContain("0");
  });

  test("a clinic that is not ACTIVE is shown with its reason and cannot be chosen; 'choose those shown' skips it, so the count and the confirmation say 2", async () => {
    const fetchMock = renderPanel(standard);
    const sinai = (await screen.findByTestId(`pick-${SINAI}`)) as HTMLInputElement;
    expect(sinai.disabled).toBe(true);
    expect(screen.getByTestId(`pick-why-${SINAI}`).textContent).toMatch(/لا تصلها رسائل|receives no messages/);
    fireEvent.click(sinai);
    fireEvent.click(screen.getByTestId("picker-all"));
    expect(screen.getByTestId("picker-count").textContent).toContain("2");
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "Renewal reminder." } });
    fireEvent.click(screen.getByTestId("message-send"));
    expect(screen.getByTestId("message-confirm").textContent).toContain("2");
    fireEvent.click(screen.getByTestId("message-confirm-send"));
    await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
    expect(JSON.parse(String(posts(fetchMock)[0]![1]!.body)).tenantIds).toEqual([NILE, DELTA]);
  });

  test("nothing can be sent with no clinic chosen, or over 4,000 characters", async () => {
    renderPanel(standard);
    fireEvent.change(await screen.findByTestId("message-body"), { target: { value: "Hello." } });
    expect((screen.getByTestId("message-send") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByTestId(`pick-${NILE}`));
    expect((screen.getByTestId("message-send") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "x".repeat(4001) } });
    expect((screen.getByTestId("message-send") as HTMLButtonElement).disabled).toBe(true);
  });

  test("a file chosen in the box is uploaded once to the send, by its batch, never once per clinic", async () => {
    const fetchMock = renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`pick-${NILE}`));
    fireEvent.click(screen.getByTestId(`pick-${DELTA}`));
    fireEvent.change(screen.getByTestId("message-body"), { target: { value: "The new price list." } });
    expect(screen.getByTestId("message-no-patient-data")).toBeTruthy();
    fireEvent.change(screen.getByTestId("message-files"), { target: { files: [new File([new Uint8Array(8)], "prices.png", { type: "image/png" })] } });
    fireEvent.click(screen.getByTestId("message-send"));
    fireEvent.click(screen.getByTestId("message-confirm-send"));
    await waitFor(() => expect(posts(fetchMock).map(([url]) => String(url))).toContain("/api/platform/messages/batches/b1/files"));
    expect(posts(fetchMock).filter(([url]) => String(url).includes("/files"))).toHaveLength(1);
  });

  test("the history lists a message's files, each with a download", async () => {
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:stub");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const fetchMock = renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`history-file-${MESSAGE.id}-f9`));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url) === "/api/platform/messages/files/f9/content")).toBe(true));
    expect(screen.queryByText(/تعذّر تنزيل الملف|could not be downloaded/)).toBeNull();
  });

  test("each admin's copy shows read or unread, as the server says", async () => {
    renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`message-recipients-${MESSAGE.id}`));
    expect((await screen.findByTestId("recipient-r1")).textContent).toContain("Mona");
    expect(screen.getByTestId("recipient-r1").querySelector(".text-success")).not.toBeNull();
    expect(screen.getByTestId("recipient-r2").querySelector(".text-warning")).not.toBeNull();
  });
});
