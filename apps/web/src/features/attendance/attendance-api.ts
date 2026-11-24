// ATTENDANCE-DESIGN v2: the admin's attendance calls, mirroring apps/api/src/modules/attendance/. The grid's letters, lateness and
// overtime are the server's; this file only carries them, and turns a cell's HH:MM into the instant the server stores.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type Outcome<T> = { ok: true; value: T } | { ok: false; code: string; params: Record<string, unknown> };
export type Located = { kind: "POSITION"; latitude: number; longitude: number; accuracyM: number } | { kind: "REFUSED" } | { kind: "UNAVAILABLE" };
export const DAY_STATES = ["PRESENT", "ABSENT", "LATE", "REST", "HOLIDAY", "LEAVE"] as const;
export type DayState = (typeof DAY_STATES)[number];
export type Letter = "P" | "A" | "L" | "R" | "H" | "V" | "";
export const LETTER_OF: Record<DayState, Letter> = { PRESENT: "P", ABSENT: "A", LATE: "L", REST: "R", HOLIDAY: "H", LEAVE: "V" };

export interface StaffRow {
  id: string; fullName: string; branchId: string; branchName: string; whatsappE164: string; shiftStart: string; shiftEnd: string; restWeekday: number;
  active: boolean; enrolled: boolean; link: { issuedAt: string; bound: boolean } | null;
}
export interface Point {
  branchId: string; name: string; latitude: number | null; longitude: number | null; radiusM: number; mapLatitude: number | null; mapLongitude: number | null;
  weekDays: 5 | 6; closedWeekdays: number[];
}
export interface SessionView {
  id: string; inAt: string; outAt: string | null; recordedInAt: string; recordedOutAt: string | null; inMode: string; outMode: string | null;
  inFace: string | null; outFace: string | null; inDistanceM: number | null; outDistanceM: number | null; inSelfie: boolean; outSelfie: boolean;
}
export interface MarkView {
  id: string; staffMemberId: string | null; kind: string; state: DayState | null; clinicDate: string; at: string | null; withdrawsMarkId: string | null;
  requestId: string | null; note: string | null; by: string; createdAt: string;
}
export interface Cell {
  date: string; letter: Letter; branchOpen: boolean; overridden: boolean; workedMinutes: number; lateMinutes: number; excused: boolean; excusedMinutes: number;
  overtimeMinutes: number;
  open: boolean; faceMismatch: boolean; sessions: SessionView[];
}
export interface StaffMonth {
  staffMemberId: string; fullName: string; shiftStart: string; shiftEnd: string; shiftMinutes: number; restWeekday: number; locked: boolean;
  payment: { id: string; paidMinor: number; issuedAt: string; salaryMinor: number; overtimeMinor: number; deductionsMinor: number; computedMinor: number } | null;
  cells: Cell[]; marks: MarkView[];
}
export interface Salary {
  salaryMinor: number; workingDays: number; dayWageMinor: number; hourlyRateMinor: number; lateMinutes: number; absentDays: number; overtimeMinutes: number;
  multiplier: number; overtimeMinor: number; absenceMinor: number; latenessMinor: number; computedMinor: number; locked: boolean;
}
export interface RequestRow {
  id: string; staffMemberId: string; fullName: string; branchName: string; kind: "LEAVE" | "LATE"; clinicDate: string; expectedTime: string | null; note: string | null;
  createdAt: string; status: "PENDING" | "APPROVED" | "REJECTED"; decisionNote: string | null; decidedBy: string | null;
}
export interface Revocation { membershipId: string; fullName: string; revoked: boolean }

const JSON_HEADERS = { "content-type": "application/json" };
async function outcome<T>(response: Response): Promise<Outcome<T>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, value: body as T };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "UNKNOWN", params: (body["params"] as Record<string, unknown>) ?? {} };
}
async function read<T>(authFetch: AuthFetch, path: string): Promise<T> {
  const response = await authFetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as T;
}

export function locate(geolocation: Geolocation | undefined = typeof navigator === "undefined" ? undefined : navigator.geolocation, timeoutMs = 10_000): Promise<Located> {
  if (geolocation === undefined) return Promise.resolve({ kind: "UNAVAILABLE" });
  return new Promise((resolve) => {
    geolocation.getCurrentPosition(
      (position) => resolve({ kind: "POSITION", latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyM: position.coords.accuracy }),
      (error) => resolve({ kind: error.code === 1 ? "REFUSED" : "UNAVAILABLE" }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

export const loadStaff = (authFetch: AuthFetch) => read<StaffRow[]>(authFetch, "/api/attendance/staff");
export const createStaff = async (authFetch: AuthFetch, body: { branchId: string; fullName: string; whatsapp: string; shiftStart: string; shiftEnd: string; restWeekday: number }) =>
  outcome<{ id: string }>(await authFetch("/api/attendance/staff", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }));
export const updateStaff = async (authFetch: AuthFetch, id: string, body: Record<string, unknown>) =>
  outcome<{ id: string }>(await authFetch(`/api/attendance/staff/${id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(body) }));
export const issueLink = async (authFetch: AuthFetch, id: string) =>
  outcome<{ token: string; path: string }>(await authFetch(`/api/attendance/staff/${id}/link`, { method: "POST" }));
export const sendLink = async (authFetch: AuthFetch, id: string) =>
  outcome<{ state: "HELD_TEMPLATE" | "NOT_BUILT" }>(await authFetch(`/api/attendance/staff/${id}/link/whatsapp`, { method: "POST" }));
export const clearFace = async (authFetch: AuthFetch, id: string) => outcome<{ cleared: true }>(await authFetch(`/api/attendance/staff/${id}/face/clear`, { method: "POST" }));
const blobUrl = async (response: Response): Promise<string | null> => (response.ok ? URL.createObjectURL(await response.blob()) : null);
export const facePhoto = async (authFetch: AuthFetch, staffMemberId: string) => blobUrl(await authFetch(`/api/attendance/staff/${staffMemberId}/face`));
export const selfiePhoto = async (authFetch: AuthFetch, sessionId: string, end: "in" | "out") => blobUrl(await authFetch(`/api/attendance/sessions/${sessionId}/selfie/${end}`));

export const loadPoints = (authFetch: AuthFetch) => read<Point[]>(authFetch, "/api/attendance/branches");
export const savePoint = async (authFetch: AuthFetch, branchId: string, body: { latitude: number | null; longitude: number | null; radiusM: number; weekDays: 5 | 6; closedWeekdays: number[] }) =>
  outcome<{ branchId: string }>(await authFetch(`/api/attendance/branches/${branchId}/point`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(body) }));

export const loadTimesheet = (authFetch: AuthFetch, branchId: string, month: string) => read<StaffMonth[]>(authFetch, `/api/attendance/timesheet?branchId=${branchId}&month=${month}`);
export async function downloadMonth(authFetch: AuthFetch, branchId: string, month: string): Promise<void> {
  const response = await authFetch(`/api/attendance/timesheet/export?branchId=${branchId}&month=${month}`);
  if (!response.ok) throw new Error(`GET /attendance/timesheet/export -> ${response.status}`);
  const named = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? `attendance_${month}.xlsx`;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = named;
  link.click();
  URL.revokeObjectURL(url);
}
export const addMark = async (authFetch: AuthFetch, body: { branchId: string; clinicDate: string; kind: string } & Record<string, unknown>) =>
  outcome<{ id: string }>(await authFetch("/api/attendance/marks", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }));
export const addSession = async (authFetch: AuthFetch, body: { staffMemberId: string; clinicDate: string; checkIn: string; checkOut?: string }) =>
  outcome<{ id: string }>(await authFetch("/api/attendance/sessions", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }));

export const loadRequests = (authFetch: AuthFetch, all = false) =>
  all ? read<RequestRow[]>(authFetch, "/api/attendance/requests?show=all") : read<RequestRow[]>(authFetch, "/api/attendance/requests");
export const loadPendingCount = (authFetch: AuthFetch) => read<{ pending: number }>(authFetch, "/api/attendance/requests/pending-count");
export const decideRequest = async (authFetch: AuthFetch, id: string, body: { decision: "APPROVED" | "REJECTED"; note?: string }) =>
  outcome<{ decided: true }>(await authFetch(`/api/attendance/requests/${id}/decision`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }));

export const previewSalary = async (authFetch: AuthFetch, query: { staffMemberId: string; month: string; salaryMinor: number; multiplier: number }) =>
  outcome<Salary>(await authFetch(`/api/attendance/salary/preview?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()}`));
export const paySalary = async (authFetch: AuthFetch, body: { staffMemberId: string; month: string; salaryMinor: number; multiplier: number; paidMinor: number }) =>
  outcome<{ paymentId: string; expenseId: string }>(await authFetch("/api/attendance/salary/pay", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }));
export const voidSalary = async (authFetch: AuthFetch, paymentId: string, reason: string) =>
  outcome<{ voided: true }>(await authFetch(`/api/attendance/salary/${paymentId}/void`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ reason }) }));

export const loadRevocations = (authFetch: AuthFetch) => read<Revocation[]>(authFetch, "/api/attendance/grants/salaries");
export const setRevocation = async (authFetch: AuthFetch, membershipId: string, revoked: boolean) =>
  outcome<{ revoked: boolean }>(await authFetch(`/api/attendance/grants/salaries/${membershipId}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ revoked }) }));

export function inForce(marks: readonly MarkView[]): MarkView[] {
  const withdrawn = new Set(marks.filter((m) => m.kind === "WITHDRAW").map((m) => m.withdrawsMarkId));
  return marks.filter((m) => m.kind !== "WITHDRAW" && !withdrawn.has(m.id));
}

export function instantOf(date: string, hhmm: string, offsetMinutes: number): string {
  const [hour, minute] = hhmm.split(":").map(Number) as [number, number];
  return new Date(Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute - offsetMinutes) * 60_000).toISOString();
}
