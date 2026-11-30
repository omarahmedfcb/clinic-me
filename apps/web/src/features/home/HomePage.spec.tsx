// HOME-DESIGN: each role's home from the endpoints that already serve it; a doctor never reads revenue, reception never the financial
// report; an empty day says so; a failed read says so rather than showing zero; every number opens its screen.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ALL_TRANSLATION_KEYS } from "../../i18n/strings.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { HomePage } from "./HomePage.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PAST = "2000-01-01T08:00:00.000Z";
const FUTURE = "2099-01-01T08:00:00.000Z";
const booking = (id: string, doctorName: string, status: string, startsAt = FUTURE) =>
  ({ appointmentId: id, patientName: `P ${id}`, doctorId: doctorName, doctorName, serviceId: "s", serviceName: "S", startsAt, status });
const BOOKINGS = [
  booking("1", "د. سارة", "ARRIVED"), booking("2", "د. سارة", "WAITING"), booking("3", "د. سارة", "IN_CONSULTATION"),
  booking("4", "د. سارة", "COMPLETED"), booking("5", "د. عمر", "BOOKED", PAST), booking("6", "د. عمر", "BOOKED"), booking("7", "د. عمر", "CANCELLED"),
];
const QUEUE = { date: "2026-11-15", entries: [
  { appointmentId: "q1", patientName: "Late Comer", status: "WAITING", scheduledStart: "2026-11-15T08:00:00Z", waitingStartedAt: "2026-11-15T09:30:00Z" },
  { appointmentId: "q2", patientName: "Longest Wait", status: "WAITING", scheduledStart: "2026-11-15T09:00:00Z", waitingStartedAt: "2026-11-15T08:10:00Z" },
] };

let me: Record<string, unknown> = {};
let routes: Record<string, () => Response> = {};
const requested: string[] = [];
const api = vi.fn(async (path: string) => {
  requested.push(path);
  const match = Object.keys(routes).find((prefix) => path.startsWith(prefix));
  return match === undefined ? json({}, 404) : routes[match]!();
});
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<typeof import("../auth/session.tsx")>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api, me }) };
});

const person = (role: string, permissions: Record<string, string>, extra: Record<string, unknown> = {}) => ({
  user: { id: "u1", fullName: "منى سالم", phoneE164: "+201000000000", email: null, locale: null }, membershipId: "m1", tenantId: "t1",
  currency: "EGP", role, memberships: [], permissions, ...extra,
});
const DESK_ROUTES = {
  "/api/schedule/day/bookings": () => json({ bookings: BOOKINGS }),
  "/api/payments/overview": () => json({ outstandingMinor: 45_000, charges: [{ balanceMinor: 30_000 }, { balanceMinor: 15_000 }, { balanceMinor: 0 }] }),
  "/api/whatsapp/outbound/failed-today": () => json({ date: "2026-11-15", failed: 3 }),
};

vi.mock("../appointment-detail/AppointmentDetailPanel.tsx", () => ({
  AppointmentDetailPanel: ({ appointmentId }: { appointmentId: string | null }) => <div data-testid="detail-panel">{appointmentId ?? "closed"}</div>,
}));

const DOCTORS = [
  { id: "d1", membershipId: "m1", fullName: "Amal Hassan", title: "Dr.", specialty: "Dermatology", licenseNumber: "1", isActive: true },
  { id: "d2", membershipId: "m2", fullName: "Omar Said", title: "Dr.", specialty: "Paediatrics", licenseNumber: "2", isActive: true },
];
const dayOf = (doctorId: string) => ({
  date: "x", doctorId, fullyBooked: false, unavailable: [], free: [],
  working: [{ start: "2026-11-15T07:00:00Z", end: "2026-11-15T11:00:00Z", utcOffsetMinutes: 120 }],
  busy: [{ start: "2026-11-15T08:00:00Z", end: "2026-11-15T08:30:00Z", appointmentId: `appt-${doctorId}`, status: "ARRIVED" }],
});
const DAY_ROUTES = {
  "/api/doctors": () => json(DOCTORS),
  "/api/schedule/day?": () => json(dayOf(new URL(String(requested.at(-1)), "http://x").searchParams.get("doctorId") ?? "")),
};

function renderHome() {
  const onNavigate = vi.fn();
  render(<LocaleProvider><ToastProvider><HomePage onNavigate={onNavigate} /></ToastProvider></LocaleProvider>);
  return onNavigate;
}
const value = async (testId: string) => (await screen.findByTestId(`${testId}-value`)).textContent;

afterEach(() => { cleanup(); requested.length = 0; api.mockClear(); });

describe("the home screen", () => {
  test("a doctor: greeted by name, today's states, the longest-waiting patient next, open drafts, and no revenue read", async () => {
    me = person("DOCTOR", { "visits.write": "full", "reports.financial": "own", "payments.read": "own" }, { holdsDoctorRecord: true });
    routes = { "/api/schedule/day/bookings": () => json({ bookings: BOOKINGS.slice(0, 4) }), "/api/queue/today": () => json(QUEUE), "/api/visits/open": () => json([{}, {}]) };
    const onNavigate = renderHome();
    expect(screen.getByTestId("home-greeting").textContent).toMatch(/^(صباح|مساء) الخير، د\. منى$/);
    expect([await value("home-doctor-arrived"), await value("home-doctor-waiting"), await value("home-doctor-in-consultation"), await value("home-doctor-done")]).toEqual(["1", "1", "1", "1"]);
    expect((await screen.findByTestId("home-doctor-next-name")).textContent).toContain("Longest Wait");
    expect(await value("home-doctor-drafts")).toBe("2");
    fireEvent.click(screen.getByTestId("home-doctor-drafts"));
    expect(onNavigate.mock.calls.map(([path]) => path)).toEqual(["/visits"]);
    // Ruled 2026-11-26: «ابدأ اليوم» is gone from the doctor's home, button and string both.
    expect(screen.queryByTestId("home-start-day")).toBeNull();
    expect(screen.queryByText("ابدأ اليوم")).toBeNull();
    expect(ALL_TRANSLATION_KEYS as readonly string[]).not.toContain("home.doctor.start");
    expect(requested.some((path) => path.startsWith("/api/reports/") || path.startsWith("/api/payments/"))).toBe(false);
    expect(screen.queryByTestId("home-owner-revenue")).toBeNull();
  });

  test("reception: bookings per doctor, arrived and late, unpaid charges and failed messages; never the financial report", async () => {
    me = person("RECEPTIONIST", { "payments.read": "full", "reports.financial": "none" });
    routes = DESK_ROUTES;
    const onNavigate = renderHome();
    expect([await value("home-desk-bookings"), await value("home-desk-arrived"), await value("home-desk-late")]).toEqual(["6", "4", "1"]);
    expect([...screen.getByTestId("home-desk-per-doctor").querySelectorAll("li")].map((li) => [li.querySelector(".font-semibold")?.textContent, li.querySelector(".numeric")?.textContent]))
      .toEqual([["د. سارة", "4"], ["د. عمر", "2"]]);
    // DESIGN-SYSTEM.md §1 (2026-11-29): the count sits beside the name, not at the far edge of the row.
    for (const li of screen.getByTestId("home-desk-per-doctor").querySelectorAll("li")) {
      expect(li.className).not.toContain("justify-between");
      expect(li.className).toContain("py-row");
    }
    expect(await value("home-desk-unpaid")).toMatch(/^2/);
    expect(await value("home-desk-failed")).toBe("3");
    for (const id of ["home-desk-bookings", "home-desk-late", "home-desk-unpaid", "home-check-in"]) fireEvent.click(screen.getByTestId(id));
    expect(onNavigate.mock.calls.map(([path]) => path)).toEqual(["/day", "/day", "/payments", "/queue"]);
    expect(requested.some((path) => path.startsWith("/api/reports/"))).toBe(false);
  });

  test("an owner: the desk's numbers, today's and this month's revenue, and the alerts already raised", async () => {
    me = person("OWNER", { "payments.read": "full", "reports.financial": "full" }, { subscriptionNotice: { endsOn: "2026-11-25", daysLeft: 10 } });
    routes = {
      ...DESK_ROUTES,
      "/api/reports/payments?period=DAY": () => json({ collectedMinor: 120_000, byDoctor: [] }),
      "/api/reports/payments?period=MONTH": () => json({ collectedMinor: 3_400_000, byDoctor: [] }),
      "/api/operator-messages/unread": () => json({ unread: 1 }),
      "/api/team-threads": () => json({ threads: [], unread: 2 }),
      "/api/doctor-limit-requests": () => json({ maxDoctors: 2, requests: [{ status: "PENDING" }, { status: "APPROVED" }] }),
    };
    const onNavigate = renderHome();
    expect(await value("home-owner-revenue-today")).toContain("1,200");
    expect(await value("home-owner-revenue-month")).toContain("34,000");
    expect(screen.getByTestId("home-owner-subscription").textContent).toContain("10");
    expect([await value("home-owner-unread"), await value("home-owner-limit-requests"), await value("home-desk-bookings")]).toEqual(["3", "1", "6"]);
    fireEvent.click(screen.getByTestId("home-owner-unread"));
    fireEvent.click(screen.getByTestId("home-owner-limit-requests"));
    fireEvent.click(screen.getByTestId("home-owner-revenue-month"));
    expect(onNavigate.mock.calls.map(([path]) => path)).toEqual(["/messages", "/doctors", "/reports"]);
    // Ruled 2026-11-26: a patient's arrival, worded so it is not taken for the staff's own attendance check-in.
    expect(screen.getByTestId("home-check-in").textContent).toBe("وصول مريض");
  });

  test("a practising owner gets the doctor's own day: their next patient with their data, their counts, no owner blocks", async () => {
    me = person("OWNER", { "appointments.read": "full", "visits.write": "full", "visits.readContent": "full", "reports.financial": "full",
      "payments.read": "full", "expenses.read": "full", "clinicSettings.manage": "full" }, { holdsDoctorRecord: true });
    routes = {
      ...DAY_ROUTES,
      "/api/schedule/day/bookings": () => json({ bookings: BOOKINGS.slice(0, 2) }),
      "/api/queue/today": () => json({ date: "x", entries: [
        { appointmentId: "c1", doctorId: "d2", patientName: "Colleague Patient", status: "WAITING", scheduledStart: "2026-11-15T07:00:00Z", waitingStartedAt: "2026-11-15T07:00:00Z" },
        { appointmentId: "o1", doctorId: "d1", patientName: "Own Patient", status: "WAITING", scheduledStart: "2026-11-15T09:00:00Z", arrivedAt: "2026-11-15T08:50:00Z", waitingStartedAt: "2026-11-15T08:50:00Z" },
      ] }),
      "/api/visits/open": () => json([]),
    };
    renderHome();
    expect((await screen.findByTestId("home-doctor-next-name")).textContent).toBe("Own Patient");
    expect(screen.getByTestId("home-doctor-start-visit")).toBeTruthy();
    expect(await value("home-doctor-arrived")).toBe("1");
    expect(screen.getByTestId("home-greeting").textContent).toContain("د. منى");
    expect(screen.queryByTestId("home-owner")).toBeNull();
    expect(screen.queryByTestId("home-desk")).toBeNull();
    expect(requested.some((path) => path.startsWith("/api/schedule/day/bookings?") && path.endsWith("&doctorId=d1"))).toBe(true);
    expect(requested.some((path) => path.startsWith("/api/reports/") || path.startsWith("/api/payments/"))).toBe(false);
    expect(await screen.findByTestId("day-own-doctor")).toBeTruthy();
    expect(screen.queryByTestId("day-doctor-select")).toBeNull();
  });

  test.each(["OWNER", "ADMIN"])("a practising %s's pending approvals load: their own booking and the transfer to their own record, not a colleague's", async (role) => {
    me = person(role, { "appointments.read": "full", "visits.write": "full", "visits.readContent": "full", "patients.transfer.read": role === "OWNER" ? "own" : "full" },
      { holdsDoctorRecord: true });
    const transfer = (id: string, toDoctorId: string) => ({ id, patientId: "p", patientName: `T ${id}`, fromDoctorId: "dx", fromDoctorName: "د. عمر", toDoctorId,
      toDoctorName: "x", appointmentId: "a", status: "PENDING", reason: null, decisionNote: null, requestedAt: "2026-11-15T07:00:00Z", decidedAt: null, initiatedByName: "منى" });
    routes = {
      ...DAY_ROUTES,
      "/api/schedule/day/bookings": () => json({ bookings: [] }),
      "/api/queue/today": () => json({ date: "x", entries: [] }),
      "/api/visits/open": () => json([]),
      "/api/appointments-pending-approval": () => json({ bookings: [{ appointmentId: "b1", patientName: "Own Booking", serviceNameAr: "كشف", serviceNameEn: "Visit",
        scheduledStart: "2026-11-15T09:00:00Z", status: "BOOKED", pendingSince: "2026-11-15T06:00:00Z", requestedByName: null }] }),
      "/api/transfers": () => json({ transfers: [transfer("t-own", "d1"), transfer("t-colleague", "d2")] }),
    };
    renderHome();
    expect((await screen.findByTestId("decision-position")).textContent).toBe("1 من 2");
    expect(screen.queryByText("تعذّر تحميل ما ينتظر موافقتك")).toBeNull();
    expect(requested.some((path) => path.startsWith("/api/transfers"))).toBe(true);
  });

  test("this month's net opens the expenses, and is neither fetched nor shown without expenses.read", async () => {
    me = person("ADMIN", { "payments.read": "full", "reports.financial": "full", "expenses.read": "full" });
    routes = { ...DESK_ROUTES, "/api/reports/profit-and-loss": () => json({ netMinor: 2_500_000, currency: "EGP" }) };
    const onNavigate = renderHome();
    expect(await value("home-owner-net-month")).toContain("25,000");
    fireEvent.click(screen.getByTestId("home-owner-net-month"));
    expect(onNavigate.mock.calls.map(([path]) => path)).toEqual(["/expenses"]);
    cleanup();
    requested.length = 0;

    me = person("ADMIN", { "payments.read": "full", "reports.financial": "full" });
    routes = { ...DESK_ROUTES, "/api/reports/payments?period=MONTH": () => json({ collectedMinor: 1, byDoctor: [] }) };
    renderHome();
    await value("home-owner-revenue-month");
    expect(screen.queryByTestId("home-owner-net-month")).toBeNull();
    expect(requested.some((path) => path.startsWith("/api/reports/profit-and-loss"))).toBe(false);
  });

  test("an empty day says so in one friendly line, for the doctor and for the desk", async () => {
    for (const role of ["DOCTOR", "RECEPTIONIST"]) {
      me = person(role, { "payments.read": "full" });
      routes = { ...DESK_ROUTES, "/api/schedule/day/bookings": () => json({ bookings: [] }), "/api/queue/today": () => json({ date: "x", entries: [] }), "/api/visits/open": () => json([]) };
      renderHome();
      expect((await screen.findByTestId("home-empty-day")).textContent).toBe("لا مواعيد اليوم. يوم هادئ.");
      cleanup();
    }
  });

  test("each tile's colour carries its meaning, and an alert tone only when there is something to alert", async () => {
    me = person("OWNER", { "payments.read": "full", "reports.financial": "full" });
    routes = {
      ...DESK_ROUTES,
      "/api/reports/payments?period=DAY": () => json({ collectedMinor: 1, byDoctor: [] }),
      "/api/reports/payments?period=MONTH": () => json({ collectedMinor: 1, byDoctor: [] }),
    };
    renderHome();
    await value("home-owner-revenue-today");
    const tone = (id: string) => screen.getByTestId(id).getAttribute("data-tone");
    expect({ arrived: tone("home-desk-arrived"), late: tone("home-desk-late"), unpaid: tone("home-desk-unpaid"), failed: tone("home-desk-failed"),
      revenueToday: tone("home-owner-revenue-today"), revenueMonth: tone("home-owner-revenue-month"), bookings: tone("home-desk-bookings") })
      .toEqual({ arrived: "success", late: "danger", unpaid: "warning", failed: "danger", revenueToday: "primary", revenueMonth: "primary", bookings: "plain" });
    cleanup();

    me = person("DOCTOR", {});
    routes = { "/api/schedule/day/bookings": () => json({ bookings: BOOKINGS.slice(0, 4) }), "/api/queue/today": () => json(QUEUE), "/api/visits/open": () => json([]) };
    renderHome();
    await value("home-doctor-drafts");
    expect([tone("home-doctor-arrived"), tone("home-doctor-waiting"), tone("home-doctor-in-consultation"), tone("home-doctor-done"), tone("home-doctor-drafts")])
      .toEqual(["success", "info", "info", "success", "plain"]);
    cleanup();

    me = person("RECEPTIONIST", { "payments.read": "full" });
    routes = { ...DESK_ROUTES, "/api/whatsapp/outbound/failed-today": () => json({ date: "x", failed: 0 }), "/api/schedule/day/bookings": () => json({ bookings: [booking("1", "د. سارة", "BOOKED")] }) };
    renderHome();
    await value("home-desk-failed");
    expect([tone("home-desk-late"), tone("home-desk-failed")]).toEqual(["plain", "plain"]);
  });

  test("«استعراض الشهر» opens the month book for whoever may read appointments, and no one else; the next patient's time is 12-hour", async () => {
    me = person("DOCTOR", { "appointments.read": "own" });
    routes = { "/api/schedule/day/bookings": () => json({ bookings: BOOKINGS.slice(0, 4) }), "/api/queue/today": () => json(QUEUE), "/api/visits/open": () => json([]) };
    const onNavigate = renderHome();
    expect((await screen.findByTestId("home-doctor-next-name")).textContent).toBe("Longest Wait");
    expect(screen.getByTestId("home-doctor-next-time").textContent).toMatch(/^⁧\d{1,2}:00 [صم]⁩$/);
    fireEvent.click(screen.getByTestId("home-open-month"));
    expect(onNavigate).toHaveBeenCalledWith("/appointments");
    cleanup();
    me = person("RECEPTIONIST", { "appointments.read": "none", "payments.read": "full" });
    routes = DESK_ROUTES;
    renderHome();
    await value("home-desk-bookings");
    expect(screen.queryByTestId("home-open-month")).toBeNull();
  });

  test("a read that failed says it could not load, never zero", async () => {
    me = person("RECEPTIONIST", { "payments.read": "full" });
    routes = { ...DESK_ROUTES, "/api/whatsapp/outbound/failed-today": () => json({}, 500) };
    renderHome();
    expect(await value("home-desk-failed")).toBe("تعذّر التحميل");
  });

  test("a doctor's home shows their own day's timeline, no picker, and a tap opens the appointment", async () => {
    me = person("DOCTOR", { "appointments.read": "own" });
    routes = {
      ...DAY_ROUTES, "/api/queue/today": () => json({ date: "x", entries: [] }), "/api/visits/open": () => json([]),
      "/api/schedule/day/bookings": () => json({ bookings: [{ ...booking("x", "Dr. Amal Hassan", "ARRIVED"), appointmentId: "appt-d1", patientName: "Amal's Patient" }] }),
    };
    renderHome();
    const timeline = await screen.findByTestId("home-timeline");
    expect((await within(timeline).findByTestId("day-own-doctor")).textContent).toContain("Dr. Amal Hassan — Dermatology");
    expect(within(timeline).queryByTestId("day-doctor-select")).toBeNull();
    await waitFor(() => expect(requested).toContain(`/api/schedule/day?doctorId=d1&date=${clinicToday()}`));
    fireEvent.click(await within(timeline).findByRole("button", { name: /Amal's Patient/ }));
    expect(screen.getByTestId("detail-panel").textContent).toBe("appt-d1");
  });

  // DESIGN-SYSTEM.md v2 §5: the reception's day is the appointments table, its doctor dropdown in place of the timeline's picker.
  test("a receptionist's home shows the doctor dropdown over the day's appointments; without appointments.read there is none", async () => {
    me = person("RECEPTIONIST", { "appointments.read": "full", "payments.read": "full" });
    routes = { ...DESK_ROUTES, ...DAY_ROUTES };
    renderHome();
    const card = await screen.findByTestId("home-desk-appointments");
    await waitFor(() => expect(within(card).getByTestId("home-desk-doctor").querySelectorAll("option").length).toBe(3));
    expect([...within(card).getByTestId("home-desk-doctor").querySelectorAll("option")].map((option) => option.textContent)).toEqual(["كل الأطباء", "Dr. Amal Hassan", "Dr. Omar Said"]);
    cleanup();
    me = person("RECEPTIONIST", { "appointments.read": "none", "payments.read": "full" });
    renderHome();
    await value("home-desk-bookings");
    expect(screen.queryByTestId("home-desk-appointments")).toBeNull();
    expect(screen.queryByTestId("home-timeline")).toBeNull();
  });

  // Founder's note on the #310 preview (2026-11-21): «د.» belongs to any membership holding a doctor record, whatever its role,
  // as `/me` reports it; never to a role by itself.
  test.each([
    ["a practising owner", "OWNER", true, "د\\. منى"],
    ["a practising admin", "ADMIN", true, "د\\. منى"],
    ["a doctor", "DOCTOR", true, "د\\. منى"],
    ["an owner who does not practise", "OWNER", false, "منى"],
    ["a DOCTOR membership with no doctor record", "DOCTOR", false, "منى"],
  ])("%s is addressed by the doctor record, not the role", (_label, role, holdsDoctorRecord, name) => {
    me = person(role, {}, { holdsDoctorRecord });
    routes = {};
    renderHome();
    expect(screen.getByTestId("home-greeting").textContent).toMatch(new RegExp(`^(صباح|مساء) الخير، ${name}$`));
  });

  test("a receptionist is greeted by first name alone, under today's full date in the clinic's calendar", async () => {
    me = person("RECEPTIONIST", { "payments.read": "full" }, { user: { id: "u2", fullName: "عبد الرحمن محمود الشناوي", phoneE164: "+201000000001", email: null, locale: null } });
    routes = DESK_ROUTES;
    renderHome();
    expect(screen.getByTestId("home-greeting").textContent).toMatch(/^(صباح|مساء) الخير، عبد الرحمن$/);
    const clinicDay = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" }).format(new Date());
    // In its right-to-left isolate since 2026-11-21, like every Arabic date the shared formatter returns.
    expect(screen.getByTestId("home-date").textContent).toBe(`⁧${clinicDay}⁩`);
    await value("home-desk-bookings");
  });

  const nextEntry = (status: string) => ({
    appointmentId: "q9", patientName: "Next One", status, scheduledStart: "2026-11-16T08:00:00Z", arrivedAt: null, waitingStartedAt: null,
  });
  const doctorRoutes = (entry: ReturnType<typeof nextEntry>) => ({
    "/api/schedule/day/bookings": () => json({ bookings: [] }), "/api/queue/today": () => json({ date: "x", entries: [entry] }),
    "/api/queue/": () => json({}), "/api/visits/open": () => json([]),
  });

  test("a checked-in next patient: the tile reads «ابدأ الكشف» and starts the visit as the queue does, then opens the record", async () => {
    me = person("DOCTOR", { "visits.write": "own" });
    routes = doctorRoutes(nextEntry("WAITING"));
    window.history.pushState({}, "", "/");
    renderHome();
    expect((await screen.findByTestId("home-doctor-start-visit")).textContent).toBe("ابدأ الكشف");
    fireEvent.click(screen.getByTestId("home-doctor-next"));
    await waitFor(() => expect(window.location.pathname).toBe("/visits/q9"));
    const start = api.mock.calls.find(([path]) => path === "/api/queue/q9/start") as [string, RequestInit] | undefined;
    expect(start?.[1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ expectedStatus: "WAITING" }) });
    window.history.pushState({}, "", "/");
  });

  test("an ARRIVED next patient offers no «ابدأ الكشف»: a start is legal from WAITING only (QA 2026-11-28 B5)", async () => {
    me = person("DOCTOR", { "visits.write": "own" });
    routes = doctorRoutes(nextEntry("ARRIVED"));
    renderHome();
    expect((await screen.findByTestId("home-doctor-next-name")).textContent).toBe("Next One");
    expect(screen.queryByTestId("home-doctor-start-visit")).toBeNull();
  });

  test("a refused start is said on the home screen, never a silent jump to the queue (QA 2026-11-28 B5)", async () => {
    me = person("DOCTOR", { "visits.write": "own" });
    routes = {
      ...doctorRoutes(nextEntry("WAITING")),
      "/api/queue/": () => json({ code: "ILLEGAL_TRANSITION", params: { event: "START_CONSULTATION", status: "ARRIVED", legalFrom: ["WAITING"] } }, 409),
    };
    renderHome();
    fireEvent.click(await screen.findByTestId("home-doctor-next"));
    expect(await screen.findByText(/لا يبدأ الكشف قبل أن يكون المريض/)).toBeTruthy();
  });

  test("a next patient not yet checked in keeps the tile as it was: no «ابدأ الكشف», and it opens the queue", async () => {
    me = person("DOCTOR", { "visits.write": "own" });
    routes = doctorRoutes(nextEntry("BOOKED"));
    const onNavigate = renderHome();
    expect((await screen.findByTestId("home-doctor-next-name")).textContent).toBe("Next One");
    expect(screen.queryByTestId("home-doctor-start-visit")).toBeNull();
    fireEvent.click(screen.getByTestId("home-doctor-next"));
    expect(onNavigate).toHaveBeenCalledWith("/queue");
    expect(requested.some((path) => path.endsWith("/start"))).toBe(false);
  });
});
