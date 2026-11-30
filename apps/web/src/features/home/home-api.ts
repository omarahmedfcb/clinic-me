// HOME-DESIGN §2–4: each number on the home screen, from the endpoint that already serves it. A read that fails is `null` and its
// tile says it could not load, never zero: a failed read is not a day on which nothing happened.
import { clinicHour } from "../../lib/clinic-clock.ts";
import type { DayBooking } from "../appointments/book-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const settle = async <T,>(read: () => Promise<T>): Promise<T | null> => {
  try { return await read(); } catch { return null; }
};

export async function loadFailedToday(authFetch: AuthFetch): Promise<number | null> {
  const response = await authFetch("/api/whatsapp/outbound/failed-today");
  if (!response.ok) return null;
  const body = (await response.json()) as { failed?: unknown };
  return typeof body.failed === "number" ? body.failed : null;
}

export async function loadPendingLimitRequests(authFetch: AuthFetch): Promise<number | null> {
  const response = await authFetch("/api/doctor-limit-requests");
  if (!response.ok) return null;
  const body = (await response.json()) as { requests?: Array<{ status?: string }> };
  return Array.isArray(body.requests) ? body.requests.filter((request) => request.status === "PENDING").length : null;
}

const ARRIVED = new Set(["ARRIVED", "WAITING", "IN_CONSULTATION", "PAUSED", "COMPLETED"]);
const NOT_HAPPENING = new Set(["CANCELLED", "NO_SHOW"]);

export interface DeskDay {
  total: number; perDoctor: Array<{ doctorId: string; doctorName: string; count: number }>; arrived: number; waiting: number; late: number;
}

export function deskDay(bookings: DayBooking[], now: Date): DeskDay {
  const live = bookings.filter((booking) => !NOT_HAPPENING.has(booking.status));
  const perDoctor = new Map<string, { doctorId: string; doctorName: string; count: number }>();
  for (const booking of live) {
    const row = perDoctor.get(booking.doctorName) ?? { doctorId: booking.doctorId, doctorName: booking.doctorName, count: 0 };
    perDoctor.set(booking.doctorName, { ...row, count: row.count + 1 });
  }
  const confirmed = (booking: DayBooking) => booking.pendingApproval !== true;
  return {
    total: live.length,
    perDoctor: [...perDoctor.values()].sort((a, b) => a.doctorName.localeCompare(b.doctorName)),
    arrived: live.filter((booking) => ARRIVED.has(booking.status) && confirmed(booking)).length,
    waiting: live.filter((booking) => (booking.status === "WAITING" || booking.status === "PAUSED") && confirmed(booking)).length,
    late: live.filter((booking) => (booking.status === "BOOKED" || booking.status === "CONFIRMED") && new Date(booking.startsAt) < now).length,
  };
}

export type DeskFilter = "all" | "waiting" | "notArrived" | "done";
const FILTERS: Record<DeskFilter, ReadonlySet<string> | null> = {
  all: null, waiting: new Set(["ARRIVED", "WAITING", "PAUSED"]), notArrived: new Set(["BOOKED", "CONFIRMED"]), done: new Set(["COMPLETED"]),
};

export function filterBookings(bookings: DayBooking[], filter: DeskFilter, doctorId: string): DayBooking[] {
  const statuses = FILTERS[filter];
  return bookings
    .filter((booking) => (statuses === null || statuses.has(booking.status)) && (doctorId === "" || booking.doctorId === doctorId))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function earliestFree(days: Array<{ doctorName: string; free: Array<{ start: string }> }>, now: Date): { doctorName: string; start: string } | null {
  const ahead = days.flatMap((day) => day.free.filter((window) => new Date(window.start) >= now).map((window) => ({ doctorName: day.doctorName, start: window.start })));
  return ahead.sort((a, b) => a.start.localeCompare(b.start))[0] ?? null;
}

export type ScheduleRow =
  | { kind: "booking"; start: string; appointmentId: string; status: DayBooking["status"]; patientName: string }
  | { kind: "free" | "closed"; start: string; end: string };

export function scheduleRows(
  day: { busy: Array<{ start: string; appointmentId: string; status: string }>; free: Array<{ start: string; end: string }>; unavailable: Array<{ start: string; end: string }> },
  bookings: DayBooking[],
): ScheduleRow[] {
  const names = new Map(bookings.map((booking) => [booking.appointmentId, booking.patientName]));
  return [
    ...day.busy.map((block) => ({ kind: "booking" as const, start: block.start, appointmentId: block.appointmentId, status: block.status, patientName: names.get(block.appointmentId) ?? "" })),
    ...day.free.map((window) => ({ kind: "free" as const, ...window })),
    ...day.unavailable.map((window) => ({ kind: "closed" as const, ...window })),
  ].sort((a, b) => a.start.localeCompare(b.start));
}

export interface DoctorDay { arrived: number; waiting: number; inConsultation: number; done: number; upcoming: number; total: number }

export function doctorDay(bookings: DayBooking[]): DoctorDay {
  // A booking waiting for the doctor's approval is not an arrival yet (SCHEDULE-DESIGN §7).
  const count = (...statuses: string[]) => bookings.filter((booking) => statuses.includes(booking.status) && booking.pendingApproval !== true).length;
  return {
    arrived: count("ARRIVED"), waiting: count("WAITING", "PAUSED"), inConsultation: count("IN_CONSULTATION"), done: count("COMPLETED"),
    upcoming: count("BOOKED", "CONFIRMED"), total: bookings.filter((booking) => !NOT_HAPPENING.has(booking.status)).length,
  };
}

export const greetingKey = (now: Date) => (clinicHour(now) < 12 ? "home.greeting.morning" : "home.greeting.evening");

const COMPOUND_FIRST = new Set(["عبد", "أبو", "أم", "أبي"]);

export function firstName(fullName: string): string {
  const tokens = fullName.trim().split(/\s+/).filter((token) => token !== "");
  if (tokens.length === 0) return "";
  return COMPOUND_FIRST.has(tokens[0]!) && tokens.length > 1 ? `${tokens[0]} ${tokens[1]}` : tokens[0]!;
}
