// SCHEDULE-DESIGN: mirrors apps/api/src/modules/schedules/schedule-settings.controller.ts and the approval routes. A refusal comes back
// as its code and params, rendered by i18n/refusals.ts; a failed read is null, never an empty list.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface Refusal { code: string; params?: Record<string, unknown> }
export type Outcome<T> = { ok: true; value: T } | { ok: false; refusal: Refusal };

export interface CapRow { branchId: string; weekday: number; serviceId: string; cap: number }
export interface CapSettings {
  caps: CapRow[];
  services: { id: string; nameAr: string; nameEn: string }[];
  days: { branchId: string; branchName: string; weekday: number }[];
}
export interface DayCap { branchId: string; serviceId: string; serviceNameAr: string; serviceNameEn: string; cap: number; live: number; remaining: number }
export interface DayOffSummary { date: string; to: string; days: number; bookings: number; willMessage: number; cannotMessage: number; connected: boolean }
export interface DayOffOutcome { date: string; to: string; days: number; cancelled: number; messaged: number; notMessaged: number; connected: boolean }
export interface PendingBooking {
  appointmentId: string; patientName: string; serviceNameAr: string; serviceNameEn: string; scheduledStart: string; status: string; pendingSince: string; requestedByName: string | null;
}

async function outcome<T>(response: Response): Promise<Outcome<T>> {
  const body = (await response.json().catch(() => ({}))) as unknown;
  if (response.ok) return { ok: true, value: body as T };
  const refusal = body as Partial<Refusal>;
  return { ok: false, refusal: { code: typeof refusal.code === "string" ? refusal.code : "INTERNAL", params: refusal.params ?? {} } };
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export async function loadCapSettings(authFetch: AuthFetch, doctorId: string): Promise<CapSettings | null> {
  const response = await authFetch(`/api/doctors/${doctorId}/schedule/caps`);
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as Partial<CapSettings> | null;
  return body !== null && Array.isArray(body.caps) && Array.isArray(body.services) && Array.isArray(body.days) ? (body as CapSettings) : null;
}

export async function saveWeekdayCaps(
  authFetch: AuthFetch,
  doctorId: string,
  input: { branchId: string; weekday: number; caps: { serviceId: string; cap: number | null }[] },
): Promise<Outcome<{ ok: true }>> {
  return outcome(await authFetch(`/api/doctors/${doctorId}/schedule/caps`, json("PUT", input)));
}

export async function loadCapsForDay(authFetch: AuthFetch, doctorId: string, date: string): Promise<DayCap[] | null> {
  try {
    const response = await authFetch(`/api/schedule/caps-for-day?doctorId=${doctorId}&date=${date}`);
    return response.ok ? ((await response.json()) as { caps: DayCap[] }).caps : null;
  } catch {
    return null;
  }
}

export async function previewDayOff(authFetch: AuthFetch, doctorId: string, date: string, to = date): Promise<Outcome<DayOffSummary>> {
  return outcome(await authFetch(`/api/doctors/${doctorId}/schedule/day-off?date=${date}&to=${to}`));
}

export async function declareDayOff(authFetch: AuthFetch, doctorId: string, date: string, to = date): Promise<Outcome<DayOffOutcome>> {
  return outcome(await authFetch(`/api/doctors/${doctorId}/schedule/day-off`, json("POST", { date, to })));
}

export async function loadPendingBookings(authFetch: AuthFetch): Promise<PendingBooking[] | null> {
  const response = await authFetch("/api/appointments-pending-approval");
  return response.ok ? ((await response.json()) as { bookings: PendingBooking[] }).bookings : null;
}

export async function decideBooking(authFetch: AuthFetch, appointmentId: string, decision: "approve" | "decline"): Promise<Outcome<{ ok: true }>> {
  return outcome(await authFetch(`/api/appointments/${appointmentId}/${decision}`, { method: "POST" }));
}

// Ruled 2026-11-19: the services a doctor offers. An empty set saved means every service of the clinic.
export interface DoctorServices { offersAll: boolean; serviceIds: string[]; services: { id: string; nameAr: string; nameEn: string }[] }

export async function loadDoctorServices(authFetch: AuthFetch, doctorId: string): Promise<DoctorServices | null> {
  const response = await authFetch(`/api/doctors/${doctorId}/schedule/services`);
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as Partial<DoctorServices> | null;
  return body !== null && Array.isArray(body.serviceIds) && Array.isArray(body.services) ? (body as DoctorServices) : null;
}

export async function saveDoctorServices(authFetch: AuthFetch, doctorId: string, serviceIds: string[]): Promise<Outcome<DoctorServices>> {
  return outcome<DoctorServices>(await authFetch(`/api/doctors/${doctorId}/schedule/services`, json("PUT", { serviceIds })));
}
