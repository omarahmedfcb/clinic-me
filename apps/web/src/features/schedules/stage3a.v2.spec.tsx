// Stage 3a (DESIGN-SYSTEM.md v2): the day view's numbers as a stat strip, status pills on the day list and the booking drawer,
// and the schedule editor's sticky action bar carrying the unsaved mark and the same save the sections send.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { DayHourRow } from "../appointments/DayHourRow.tsx";
import type { DayBooking } from "../appointments/book-api.ts";
import { DayBody } from "../day-view/DayBody.tsx";
import { DayKpis } from "../day-view/DayKpis.tsx";
import type { DayDescription } from "../day-view/day-view-api.ts";
import { SchedulesPage } from "./SchedulesPage.tsx";

vi.mock("./download.ts", () => ({ downloadCsv: vi.fn(), downloadFile: vi.fn() }));

const DOCTORS = [{ id: "d1", membershipId: "m1", fullName: "Amal Hassan", title: "Dr.", specialty: "Dermatology", licenseNumber: "1", isActive: true }];
const template = (weekday: number) => ({ id: `t${weekday}`, weekday, startTime: "09:00", endTime: "17:00", validFrom: "2026-01-01", validTo: null, breaks: [] });
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let calls: { method: string; path: string }[] = [];

async function api(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  calls.push({ method, path });
  if (path === "/api/doctors") return json(DOCTORS);
  if (path === "/api/doctors/d1/schedule" && method === "GET") return json({ doctorId: "d1", templates: [6, 0, 1, 2, 3, 4].map(template), exceptions: [] });
  if (path.startsWith("/api/schedule/range")) return json({ days: [] });
  return json({});
}

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return {
    ...actual,
    useSession: () => ({
      authFetch: api,
      me: {
        user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null }, membershipId: "m-admin", tenantId: "t1", currency: "EGP",
        role: "ADMIN", memberships: [{ membershipId: "m-admin", tenantId: "t1", tenantName: "Nile Clinic", tenantSlug: "nile", role: "ADMIN" }],
        permissions: { "doctorSchedules.manage": "full" },
      },
    }),
  };
});

const wrap = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);
const clock = { format: (at: string | number | Date) => new Date(at).toISOString().slice(11, 16) };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-26T09:00:00Z"));
  calls = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("stage 3a: the appointments and schedule screens in the v2 language", () => {
  test("the day view's four numbers are one stat strip, each cell with its icon circle and value", () => {
    wrap(<DayKpis summary={{ waiting: 2, total: 9, late: 0, completed: 4 }} />);
    const strip = screen.getByTestId("day-kpis");
    for (const key of ["waiting", "total", "late", "completed"]) {
      expect(within(strip).getByTestId(`kpi-${key}-icon`)).toBeTruthy();
      expect(within(strip).getByTestId(`kpi-${key}-value`)).toBeTruthy();
    }
    expect(screen.getByTestId("kpi-late").getAttribute("data-tone")).toBe("plain");
  });

  test("the day list shows each appointment's status as a pill", () => {
    const day: DayDescription = {
      date: "2026-10-26", doctorId: "d1", working: [{ start: "2026-10-26T08:00:00Z", end: "2026-10-26T12:00:00Z", utcOffsetMinutes: 120 }],
      busy: [{ start: "2026-10-26T08:00:00Z", end: "2026-10-26T08:30:00Z", appointmentId: "a1", status: "CONFIRMED" }],
      free: [], unavailable: [], fullyBooked: false,
    };
    wrap(<DayBody day={day} clock={clock} calendarDay={{ format: () => "2026-10-26" }} onOpenAppointment={() => undefined} />);
    const pill = screen.getAllByTestId("status-pill").find((node) => node.closest("li") !== null);
    expect(pill?.getAttribute("data-status")).toBe("CONFIRMED");
  });

  test("a booking in the drawer is a person's row: the patient's initials and a status pill", () => {
    const booking = { appointmentId: "a1", patientName: "مريم حسن", doctorId: "d1", doctorName: "Dr. Amal", startsAt: "2026-10-26T08:00:00Z", status: "BOOKED" } as DayBooking;
    wrap(<ul><DayHourRow row={{ hour: 10, bookings: [booking], freeDoctorIds: [] }} fromMs={0} bookable={false} mayAct={false}
      nameOf={new Map()} clinicTime={() => "10:00"} onNew={() => undefined} onMove={() => undefined} /></ul>);
    const row = screen.getByTestId("booking-a1");
    expect(within(row).getByTestId("avatar-initials").textContent).toBe("مح");
    expect(within(row).getByTestId("status-pill").getAttribute("data-status")).toBe("BOOKED");
  });

  test("the schedule editor's action bar says unsaved after a change, and its save sends the week as the section's does", async () => {
    wrap(<SchedulesPage />);
    const bar = await screen.findByTestId("action-bar");
    expect(within(bar).queryByTestId("schedule-bar-state")).toBeNull();
    fireEvent.change(screen.getByTestId("schedule-hours-from"), { target: { value: "10:00" } });
    expect(within(bar).getByTestId("schedule-bar-state").textContent).toBe(t("schedules.unsaved"));
    fireEvent.click(within(bar).getByTestId("schedule-bar-save"));
    await waitFor(() => expect(calls.some((call) => call.method === "PUT" && call.path === "/api/doctors/d1/schedule/templates")).toBe(true));
  });

  test("founder's #335 review: one unsaved mark, in the bar only; each section saves as «حفظ القسم» and the bar as «حفظ الكل»", async () => {
    wrap(<SchedulesPage />);
    const bar = await screen.findByTestId("action-bar");
    fireEvent.change(screen.getByTestId("schedule-hours-from"), { target: { value: "10:00" } });
    expect(screen.getAllByText(t("schedules.unsaved"))).toHaveLength(1);
    expect(within(bar).getByText(t("schedules.unsaved"))).toBeTruthy();
    for (const id of ["schedule-hours-save", "schedule-rest-save", "schedule-exceptional-save"]) {
      expect(screen.getByTestId(id).textContent).toBe("حفظ القسم");
    }
    expect(within(bar).getByTestId("schedule-bar-save").textContent).toBe("حفظ الكل");
  });
});
