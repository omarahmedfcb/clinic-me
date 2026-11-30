// DESIGN-SYSTEM.md v2 §5: what the rebuilt homes add: the desk's table checks a patient in as the queue does and filters by state,
// the earliest free time comes from the doctors' day descriptions, and the doctor's day lists free time and breaks as rows.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { earliestFree, filterBookings, scheduleRows } from "./home-api.ts";
import { HomePage } from "./HomePage.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const FUTURE = "2099-01-01T08:00:00.000Z";
const booking = (id: string, status: string, doctorId = "d1") =>
  ({ appointmentId: id, patientName: `P ${id}`, doctorId, doctorName: doctorId === "d1" ? "Dr. Amal" : "Dr. Omar", serviceId: "s", serviceName: "S", startsAt: FUTURE, status });

let routes: Record<string, () => Response> = {};
const api = vi.fn(async (path: string) => {
  const match = Object.keys(routes).find((prefix) => path.startsWith(prefix));
  return match === undefined ? json({}, 404) : routes[match]!();
});
let me: Record<string, unknown> = {};
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<typeof import("../auth/session.tsx")>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api, me }) };
});
vi.mock("../appointment-detail/AppointmentDetailPanel.tsx", () => ({
  AppointmentDetailPanel: ({ appointmentId }: { appointmentId: string | null }) => <div data-testid="detail-panel">{appointmentId ?? "closed"}</div>,
}));

const reception = (permissions: Record<string, string>) => ({
  user: { id: "u1", fullName: "منى سالم" }, membershipId: "m1", tenantId: "t1", currency: "EGP", role: "RECEPTIONIST", memberships: [], permissions,
});
const DOCTORS = [{ id: "d1", membershipId: "m9", fullName: "Amal", title: "Dr.", specialty: "Skin", licenseNumber: "1", isActive: true }];
const renderHome = () => render(<LocaleProvider><ToastProvider><HomePage onNavigate={vi.fn()} /></ToastProvider></LocaleProvider>);

afterEach(() => { cleanup(); api.mockClear(); });

describe("the reception home's table", () => {
  test("«تسجيل وصول» on a booking still to arrive checks it in as the queue does, and a booking that arrived offers «عرض»", async () => {
    me = reception({ "appointments.read": "full", "appointments.queueActions": "full" });
    routes = { "/api/schedule/day/bookings": () => json({ bookings: [booking("b1", "BOOKED"), booking("b2", "WAITING")] }), "/api/doctors": () => json(DOCTORS), "/api/queue/": () => json({}) };
    renderHome();
    fireEvent.click(await screen.findByTestId("home-desk-check-in-b1"));
    await waitFor(() => expect(api.mock.calls.some(([path]) => path === "/api/queue/b1/check-in")).toBe(true));
    const call = api.mock.calls.find(([path]) => path === "/api/queue/b1/check-in") as unknown as [string, RequestInit];
    expect(call[1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ expectedStatus: "BOOKED" }) });
    fireEvent.click(screen.getByTestId("home-desk-view-b2"));
    expect(screen.getByTestId("detail-panel").textContent).toBe("b2");
  });

  test("without queue actions every row offers «عرض» only", async () => {
    me = reception({ "appointments.read": "full", "appointments.queueActions": "none" });
    routes = { "/api/schedule/day/bookings": () => json({ bookings: [booking("b1", "BOOKED")] }), "/api/doctors": () => json(DOCTORS) };
    renderHome();
    expect(await screen.findByTestId("home-desk-view-b1")).toBeTruthy();
    expect(screen.queryByTestId("home-desk-check-in-b1")).toBeNull();
  });

  test("the filter pills narrow the rows by state", async () => {
    me = reception({ "appointments.read": "full" });
    routes = { "/api/schedule/day/bookings": () => json({ bookings: [booking("b1", "BOOKED"), booking("b2", "COMPLETED")] }), "/api/doctors": () => json(DOCTORS) };
    renderHome();
    const card = await screen.findByTestId("home-desk-appointments");
    await within(card).findByTestId("home-desk-view-b1");
    fireEvent.click(within(card).getByTestId("home-desk-filter-done"));
    expect(within(card).queryByTestId("home-desk-view-b1")).toBeNull();
    expect(within(card).getByTestId("home-desk-view-b2")).toBeTruthy();
  });

  test("the earliest free time across the doctors is the banner's", async () => {
    me = reception({ "appointments.read": "full", "appointments.write": "full" });
    routes = {
      "/api/schedule/day/bookings": () => json({ bookings: [booking("b1", "BOOKED")] }), "/api/doctors": () => json(DOCTORS),
      "/api/schedule/day?": () => json({ date: "x", doctorId: "d1", working: [], busy: [], unavailable: [], fullyBooked: false, free: [{ start: "2099-01-01T09:30:00Z", end: "2099-01-01T10:00:00Z" }] }),
    };
    renderHome();
    const banner = await screen.findByTestId("home-desk-next-free");
    await waitFor(() => expect(within(banner).getByTestId("home-desk-next-free-time").textContent).toMatch(/\d{1,2}:30/));
    expect(banner.textContent).toContain("Dr. Amal");
  });
});

describe("the pure parts", () => {
  test("filterBookings, earliestFree and scheduleRows", () => {
    const rows = [booking("1", "BOOKED"), booking("2", "WAITING", "d2"), booking("3", "COMPLETED")];
    expect(filterBookings(rows as never, "notArrived", "").map((row) => row.appointmentId)).toEqual(["1"]);
    expect(filterBookings(rows as never, "all", "d2").map((row) => row.appointmentId)).toEqual(["2"]);
    const now = new Date("2026-11-29T09:00:00Z");
    expect(earliestFree([{ doctorName: "A", free: [{ start: "2026-11-29T08:00:00Z" }, { start: "2026-11-29T11:00:00Z" }] }, { doctorName: "B", free: [{ start: "2026-11-29T10:00:00Z" }] }], now))
      .toEqual({ doctorName: "B", start: "2026-11-29T10:00:00Z" });
    expect(scheduleRows({
      busy: [{ start: "2026-11-29T08:00:00Z", appointmentId: "a", status: "WAITING" }],
      free: [{ start: "2026-11-29T08:30:00Z", end: "2026-11-29T09:00:00Z" }], unavailable: [{ start: "2026-11-29T07:30:00Z", end: "2026-11-29T08:00:00Z" }],
    }, [{ ...booking("a", "WAITING"), patientName: "Salma" }] as never).map((row) => [row.kind, row.kind === "booking" ? row.patientName : row.start]))
      .toEqual([["closed", "2026-11-29T07:30:00Z"], ["booking", "Salma"], ["free", "2026-11-29T08:30:00Z"]]);
  });
});
