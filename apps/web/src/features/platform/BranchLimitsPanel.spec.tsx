// Step 9 A: the branch queues in the inbox — a failed read is never an empty queue, a decline carries its reason, each row
// opens the file — and the file's limit view: the admin's choice, the 30-day clock from an explicit instant, the warning.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { BranchLimitsPanel } from "./BranchLimitsPanel.tsx";
import { ClinicBranchLimit } from "./ClinicBranchLimit.tsx";

const TENANT = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-06-01T10:00:00.000Z");

const REQUEST = {
  id: "22222222-2222-4222-8222-222222222222", tenantId: TENANT, clinicName: "Shifa", status: "PENDING", requestedLimit: 3, currentLimit: 2,
  activeBranches: 2, note: null, requestedByName: "Admin", createdAt: "2026-11-01T09:00:00.000Z", decidedAt: null, decisionReason: null,
};
const GRACE = {
  id: "33333333-3333-4333-8333-333333333333", tenantId: TENANT, clinicName: "Shifa", status: "OPEN", currentLimit: 1, activeBranches: 2,
  startedAt: "2026-05-29T10:00:00.000Z", endsAt: "2026-06-28T10:00:00.000Z", deferredAt: null, deferredReason: null,
};
const VIEW = {
  maxBranches: 1, activeBranches: 2, grace: GRACE,
  branches: [
    { id: "b1", name: "Main", status: "ACTIVE", isDefault: true, chosen: false },
    { id: "b2", name: "Miami", status: "ACTIVE", isDefault: false, chosen: true },
  ],
  history: [{ id: "h1", previousLimit: 2, newLimit: 1, reason: "add-on cancelled", changedByName: "Operator", changedAt: "2026-10-30T10:00:00.000Z" }],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const onOpen = vi.fn();

function renderPanel(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(String(url), init));
  vi.stubGlobal("fetch", fetchMock);
  render(<LocaleProvider><BranchLimitsPanel onOpen={onOpen} /></LocaleProvider>);
  return fetchMock;
}

function renderLimit(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(String(url), init));
  vi.stubGlobal("fetch", fetchMock);
  render(<LocaleProvider><ClinicBranchLimit tenantId={TENANT} clinicName="Shifa" now={NOW} onChanged={() => undefined} /></LocaleProvider>);
  return fetchMock;
}

const standard = (url: string): Response =>
  url.endsWith("/platform/branch-requests") ? json({ requests: [REQUEST] })
  : url.endsWith("/platform/branch-limit-graces") ? json({ graces: [GRACE] })
  : url.endsWith(`/platform/clinics/${TENANT}/branch-limit`) ? json(VIEW)
  : json({}, 404);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the console's branch limits", () => {
  test("a failed read says so instead of showing an empty queue", async () => {
    renderPanel(() => json({}, 500));
    expect(await screen.findByTestId("limits-failed")).toBeTruthy();
    expect(screen.queryByTestId("request-queue")).toBeNull();
  });

  test("approving sends approve: true; declining waits for a reason and sends it", async () => {
    const fetchMock = renderPanel((url, init) => (init?.method === "POST" ? json({ id: REQUEST.id, status: "APPROVED" }) : standard(url)));
    fireEvent.click(await screen.findByTestId(`approve-${REQUEST.id}`));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const approve = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(approve[0]).toContain(`/platform/branch-requests/${REQUEST.id}/decision`);
    expect(JSON.parse(String(approve[1]!.body))).toEqual({ approve: true });

    fireEvent.click(await screen.findByTestId(`decline-${REQUEST.id}`));
    expect((screen.getByTestId("decline-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("decline-reason"), { target: { value: "not on this plan" } });
    fireEvent.click(screen.getByTestId("decline-confirm"));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2));
    const decline = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")[1]!;
    expect(JSON.parse(String(decline[1]!.body))).toEqual({ approve: false, reason: "not on this plan" });
  });

  test("a refused decision is shown as a sentence", async () => {
    renderPanel((url, init) => (init?.method === "POST" ? json({ code: "ALREADY_DECIDED", params: { status: "WITHDRAWN" } }, 422) : standard(url)));
    fireEvent.click(await screen.findByTestId(`approve-${REQUEST.id}`));
    expect((await screen.findByTestId("limits-refusal")).textContent).toContain("WITHDRAWN");
  });

  test("G1c: a request and a grace each open the clinic's file", async () => {
    onOpen.mockClear();
    renderPanel(standard);
    fireEvent.click(await screen.findByTestId(`open-file-${TENANT}`));
    fireEvent.click(screen.getByTestId(`open-grace-${TENANT}`));
    expect(onOpen.mock.calls).toEqual([[TENANT], [TENANT]]);
  });

  test("a clinic's view shows the admin's choice, the days left counted from the given instant, and the history", async () => {
    renderLimit(standard);
    expect((await screen.findByTestId("grace-choice")).textContent).toContain("Miami");
    expect(screen.getByTestId("grace-days-left").textContent).toBe("27");
    expect(screen.getByTestId("limit-history").textContent).toContain("add-on cancelled");
  });

  test("lowering below the active branches warns before saving, and saving needs a reason", async () => {
    const fetchMock = renderLimit((url, init) => (init?.method === "POST" ? json({ maxBranches: 1 }) : standard(url)));
    fireEvent.change(await screen.findByTestId("limit-input"), { target: { value: "2" } });
    expect(screen.queryByTestId("limit-lowering-warning")).toBeNull();
    fireEvent.change(screen.getByTestId("limit-input"), { target: { value: "1" } });
    expect(screen.getByTestId("limit-lowering-warning")).toBeTruthy();
    expect((screen.getByTestId("limit-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("limit-reason"), { target: { value: "add-on cancelled" } });
    fireEvent.click(screen.getByTestId("limit-save"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const saved = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(saved[1]!.body))).toEqual({ maxBranches: 1, reason: "add-on cancelled" });
  });
});
