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

export interface DeskDay { total: number; perDoctor: Array<{ doctorName: string; count: number }>; arrived: number; late: number }

export function deskDay(bookings: DayBooking[], now: Date): DeskDay {
  const live = bookings.filter((booking) => !NOT_HAPPENING.has(booking.status));
  const perDoctor = new Map<string, number>();
  for (const booking of live) perDoctor.set(booking.doctorName, (perDoctor.get(booking.doctorName) ?? 0) + 1);
  return {
    total: live.length,
    perDoctor: [...perDoctor].map(([doctorName, count]) => ({ doctorName, count })).sort((a, b) => a.doctorName.localeCompare(b.doctorName)),
    arrived: live.filter((booking) => ARRIVED.has(booking.status) && booking.pendingApproval !== true).length,
    late: live.filter((booking) => (booking.status === "BOOKED" || booking.status === "CONFIRMED") && new Date(booking.startsAt) < now).length,
  };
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
