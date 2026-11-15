// HOME-DESIGN: each role's home from the endpoints that already serve it; a doctor never reads revenue, reception never the financial
// report; an empty day says so; a failed read says so rather than showing zero; every number opens its screen.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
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

function renderHome() {
  const onNavigate = vi.fn();
  render(<LocaleProvider><HomePage onNavigate={onNavigate} /></LocaleProvider>);
  return onNavigate;
}
const value = async (testId: string) => (await screen.findByTestId(`${testId}-value`)).textContent;

afterEach(() => { cleanup(); requested.length = 0; api.mockClear(); });

describe("the home screen", () => {
  test("a doctor: greeted by name, today's states, the longest-waiting patient next, open drafts, and no revenue read", async () => {
    me = person("DOCTOR", { "visits.write": "full", "reports.financial": "own", "payments.read": "own" });
    routes = { "/api/schedule/day/bookings": () => json({ bookings: BOOKINGS.slice(0, 4) }), "/api/queue/today": () => json(QUEUE), "/api/visits/open": () => json([{}, {}]) };
    const onNavigate = renderHome();
    expect(screen.getByTestId("home-greeting").textContent).toMatch(/^(صباح|مساء) الخير، منى سالم$/);
    expect([await value("home-doctor-arrived"), await value("home-doctor-waiting"), await value("home-doctor-in-consultation"), await value("home-doctor-done")]).toEqual(["1", "1", "1", "1"]);
    expect(await value("home-doctor-next")).toContain("Longest Wait");
    expect(await value("home-doctor-drafts")).toBe("2");
    fireEvent.click(screen.getByTestId("home-doctor-drafts"));
    fireEvent.click(screen.getByTestId("home-start-day"));
    expect(onNavigate.mock.calls.map(([path]) => path)).toEqual(["/visits", "/queue"]);
    expect(requested.some((path) => path.startsWith("/api/reports/") || path.startsWith("/api/payments/"))).toBe(false);
    expect(screen.queryByTestId("home-owner-revenue")).toBeNull();
  });

  test("reception: bookings per doctor, arrived and late, unpaid charges and failed messages; never the financial report", async () => {
    me = person("RECEPTIONIST", { "payments.read": "full", "reports.financial": "none" });
    routes = DESK_ROUTES;
    const onNavigate = renderHome();
    expect([await value("home-desk-bookings"), await value("home-desk-arrived"), await value("home-desk-late")]).toEqual(["6", "4", "1"]);
    expect([...screen.getByTestId("home-desk-per-doctor").querySelectorAll("li")].map((li) => li.textContent)).toEqual(["د. سارة4", "د. عمر2"]);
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
});
