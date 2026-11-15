// Branches step 7, screen by screen (BRANCHES-DESIGN §5): day view, booking, queue and desk each read under the selected branch,
// and switching changes what they show. Day view and booking also draw a doctor's time in another branch as busy, time only.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { AppShell } from "./AppShell.tsx";

const MAADI = { id: "11111111-1111-4111-8111-111111111111", name: "فرع المعادي", nameEn: "Maadi", isDefault: true, status: "ACTIVE" as const };
const ZAMALEK = { id: "22222222-2222-4222-8222-222222222222", name: "فرع الزمالك", nameEn: "Zamalek", isDefault: false, status: "ACTIVE" as const };
const ME: CurrentUser = {
  user: { id: "u1", fullName: "منى", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "RECEPTIONIST",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "RECEPTIONIST" }],
  permissions: { "appointments.read": "full", "appointments.write": "full", "appointments.queueActions": "full", "payments.read": "full", "payments.record": "full" },
  branches: [MAADI, ZAMALEK], isMultiBranch: true,
};
const DOCTORS = [{ id: "d1", membershipId: "m9", fullName: "Amal Hassan", title: "Dr.", specialty: "Derm", licenseNumber: "1", isActive: true }];

/** One doctor's day; in each branch the other branch's appointments come back as time only. */
function dayFor(date: string, branch: string | undefined) {
  const at = (h: number) => `${date}T${String(h).padStart(2, "0")}:00:00.000Z`;
  const block = (h: number, id: string) => ({ start: at(h), end: at(h).replace(":00:00", ":30:00"), appointmentId: id, status: "BOOKED" });
  const elsewhere = (h: number) => ({ start: at(h), end: at(h).replace(":00:00", ":30:00"), elsewhere: true });
  const busy = branch === ZAMALEK.id ? [block(9, "z1"), elsewhere(8), elsewhere(10)] : [block(8, "m1"), block(10, "m2"), elsewhere(9)];
  return { date, doctorId: "d1", working: [{ start: at(7), end: at(12), utcOffsetMinutes: 0 }], busy, free: [], unavailable: [], fullyBooked: false };
}

const queueEntry = (id: string, patientName: string) => ({
  appointmentId: id, patientId: `p-${id}`, patientName, coverage: { standing: "NONE" }, doctorId: "d1", serviceId: "s1", status: "ARRIVED",
  scheduledStart: "2026-10-26T07:00:00Z", scheduledEnd: "2026-10-26T07:30:00Z", arrivedAt: null, waitingStartedAt: null, consultationStartedAt: null,
  waitedMs: null, isWalkIn: false, visitStatus: null,
});
const CHARGE_ID = "c1c1c1c1-1111-4111-8111-111111111111";
const CHARGE = {
  chargeId: CHARGE_ID, visitId: "v1", patientId: "p1", patientName: "مريم حسن", patientFileNumber: 42, issuedOn: "2026-11-01", status: "OPEN", subtotalMinor: 1_000,
  discountMinor: 0, discountReason: null, payerShareMinor: 0, patientShareMinor: 1_000, paidMinor: 0, balanceMinor: 1_000, discountCeilingMinor: 50, lines: [], receipts: [],
};

function renderAt(path: string) {
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const branch = (init?.headers as Record<string, string> | undefined)?.["x-branch-id"];
    const url = new URL(input, "http://localhost");
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.pathname === "/api/auth/me") return json(ME);
    if (url.pathname === "/api/whatsapp/connection") return json({ connection: null });
    if (url.pathname === "/api/notifications/count") return json({ unread: 0, latestId: null });
    if (url.pathname === "/api/doctors") return json(DOCTORS);
    if (url.pathname === "/api/schedule/day") return json(dayFor(url.searchParams.get("date") ?? "2026-11-02", branch));
    if (url.pathname === "/api/schedule/day/bookings") return json({ bookings: [] });
    if (url.pathname === "/api/schedule/month") {
      const month = url.searchParams.get("month") ?? "2026-11";
      const doctorName = branch === ZAMALEK.id ? "د. عمر سعيد" : "د. أمل حسن";
      return json({ month, days: [{ date: `${month}-20`, total: 1, byDoctor: [{ doctorId: "d1", doctorName, count: 1 }] }], doctors: [{ id: "d1", name: doctorName }], readOnly: false });
    }
    if (url.pathname.startsWith("/api/no-shows/pending")) return json({ candidates: [] });
    if (url.pathname.startsWith("/api/transfers")) return json({ transfers: [] });
    if (url.pathname.startsWith("/api/queue/today")) return json({ date: "2026-10-26", entries: [queueEntry("q1", branch === ZAMALEK.id ? "Karim Nabil" : "Sara Ali")] });
    if (url.pathname === `/api/charges/${CHARGE_ID}`) {
      return branch === ZAMALEK.id ? json({ code: "RECORD_IN_OTHER_BRANCH", params: { resource: "visit", branchId: MAADI.id } }, 404) : json(CHARGE);
    }
    if (url.pathname === `/api/charges/${CHARGE_ID}/split`) return json({ chargeId: CHARGE_ID, payerName: null, payerShareMinor: 0 });
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  window.history.pushState({}, "", path);
  render(<LocaleProvider><ToastProvider><SessionProvider initialToken="t" initialMe={ME} onSignedOut={() => {}}><AppShell /></SessionProvider></ToastProvider></LocaleProvider>);
  const headersFor = (prefix: string) => fetchMock.mock.calls
    .filter((call) => String(call[0]).startsWith(prefix))
    .map((call) => ((call[1] as RequestInit | undefined)?.headers as Record<string, string> | undefined)?.["x-branch-id"]);
  return { headersFor };
}
const switchTo = (branch: { name: string }) =>
  fireEvent.click(within(screen.getAllByTestId("branch-picker")[0]!).getByText(branch.name).closest("button")!);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("each screen reads under the selected branch", () => {
  test("day view: the day is asked for under the selected branch, and switching redraws it", async () => {
    const { headersFor } = renderAt("/day");
    await waitFor(() => expect(screen.getAllByTestId("busy-elsewhere")).toHaveLength(1));
    expect(headersFor("/api/schedule/day").every((h) => h === MAADI.id)).toBe(true);
    switchTo(ZAMALEK);
    await waitFor(() => expect(screen.getAllByTestId("busy-elsewhere")).toHaveLength(2));
    expect(headersFor("/api/schedule/day").at(-1)).toBe(ZAMALEK.id);
  });

  test("booking: the month is asked for under the selected branch, and switching shows that branch's doctors", async () => {
    const { headersFor } = renderAt("/appointments");
    const cell = () => screen.getAllByTestId(/^day-\d{4}-\d{2}-20$/)[0]!;
    await waitFor(() => expect(cell().textContent).toContain("د. أمل حسن"));
    expect(headersFor("/api/schedule/month").every((h) => h === MAADI.id)).toBe(true);
    switchTo(ZAMALEK);
    await waitFor(() => expect(cell().textContent).toContain("د. عمر سعيد"));
    expect(headersFor("/api/schedule/month").at(-1)).toBe(ZAMALEK.id);
  });

  test("queue: the queue is asked for under the selected branch, and switching shows that branch's patients", async () => {
    const { headersFor } = renderAt("/queue");
    expect(await screen.findByText("Sara Ali")).toBeTruthy();
    expect(headersFor("/api/queue/today").every((h) => h === MAADI.id)).toBe(true);
    switchTo(ZAMALEK);
    expect(await screen.findByText("Karim Nabil")).toBeTruthy();
    expect(screen.queryByText("Sara Ali")).toBeNull();
  });

  test("desk: the charge is asked for under the selected branch; switching away offers the way back", async () => {
    const { headersFor } = renderAt(`/charges/${CHARGE_ID}`);
    expect(await screen.findByText("مريم حسن")).toBeTruthy();
    expect(headersFor(`/api/charges/${CHARGE_ID}`).every((h) => h === MAADI.id)).toBe(true);
    switchTo(ZAMALEK);
    expect((await screen.findByTestId("other-branch-offer")).textContent).toContain(MAADI.name);
  });
});

describe("a doctor busy in another branch (§4.3)", () => {
  test("day view draws it as busy, time only, with nothing to open", async () => {
    renderAt("/day");
    const blocks = await screen.findAllByTestId("busy-elsewhere");
    expect(blocks.map((b) => b.tagName)).toEqual(["DIV"]);
    expect(within(await screen.findByTestId("busy-elsewhere-list")).getAllByRole("listitem")).toHaveLength(1);
  });

  test("booking: the open day lists it under the doctor, as time only", async () => {
    renderAt("/appointments");
    await waitFor(() => expect(screen.getAllByTestId(/^day-\d{4}-\d{2}-20$/)[0]!.textContent).toContain("د. أمل حسن"));
    fireEvent.click(screen.getAllByTestId(/^day-\d{4}-\d{2}-20$/)[0]!);
    const list = await screen.findByTestId("drawer-busy-elsewhere");
    expect(list.textContent).toContain("⁧9:00 ص⁩");
    expect(list.textContent).toContain("د. أمل حسن");
  });
});
