/**
 * The patient book's view of the API. Types only, plus thin fetch wrappers.
 *
 * Mirrors `apps/api/src/modules/patients/`, per CLAUDE.md's rule that modules mirror between the
 * two trees.
 *
 * ## Two endpoints, two capabilities, and they are not interchangeable
 *
 * `GET /patients/recent` is the book — `patients.browse`, reception and admin, ruled 2026-09-03.
 * `GET /patients?q=` is search — `patients.write`, which every staff role holds. The screen offers
 * both, so a receptionist who knows the name types it and a receptionist who does not scrolls.
 *
 * ## Nothing here reaches clinical content
 *
 * Visit history is **metadata only** — date, doctor, service, status, follow-up — served by
 * `visits.readIndex`. Diagnosis, examination, plan, notes and prescription items live behind
 * `visits.readContent`, which is NONE for reception, on entirely separate endpoints. That boundary
 * is endpoint separation rather than field filtering, and adding a clinical field to any type in
 * this file would be the wrong end of it (CLAUDE.md).
 */

export type PatientStatus = "ACTIVE" | "INACTIVE" | "MERGED" | "DECEASED";

export interface PatientSummary {
  id: string;
  fullNameAr: string;
  fullNameEn: string | null;
  phoneE164: string;
  dateOfBirth: string | null;
  status: PatientStatus;
}

export interface RecentPatient extends PatientSummary {
  /** Start of the most recent COMPLETED appointment. `null` means never seen, not "unknown". */
  lastSeenAt: string | null;
}

export interface PatientPage {
  patients: RecentPatient[];
  total: number;
}

export interface PatientProfile extends PatientSummary {
  secondaryPhone: string | null;
  gender: string | null;
  nationalId: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  relationshipToContact: string;
  mergedIntoPatientId: string | null;
  createdAt: string;
}

export interface OutstandingBalance {
  outstandingMinor: number;
  /** Zero means nothing has ever been billed — which a screen must not render as "paid up". */
  paymentCount: number;
}

export interface AppointmentHistoryEntry {
  id: string;
  scheduledStart: string;
  status: string;
  source: string;
  doctorId: string;
  doctorName: string | null;
  serviceName: string | null;
}

export interface VisitHistoryEntry {
  id: string;
  visitDate: string;
  doctorId: string;
  doctorName: string | null;
  serviceName: string | null;
  status: string;
  followUpDate: string | null;
}

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

async function json<T>(authFetch: AuthFetch, path: string): Promise<T> {
  const response = await authFetch(path);
  if (!response.ok) throw new Error(`GET ${path} -> ${response.status}`);
  return (await response.json()) as T;
}

export const PAGE_SIZE = 25;

export const loadPatientPage = (authFetch: AuthFetch, offset: number): Promise<PatientPage> =>
  json(authFetch, `/api/patients/recent?limit=${PAGE_SIZE}&offset=${offset}`);

export const searchPatients = (authFetch: AuthFetch, query: string): Promise<PatientSummary[]> =>
  json(authFetch, `/api/patients?q=${encodeURIComponent(query)}&limit=${PAGE_SIZE}`);

export const loadPatient = (authFetch: AuthFetch, id: string): Promise<PatientProfile> =>
  json(authFetch, `/api/patients/${id}`);

export const loadBalance = (authFetch: AuthFetch, id: string): Promise<OutstandingBalance> =>
  json(authFetch, `/api/patients/${id}/balance`);

export const loadAppointmentHistory = (
  authFetch: AuthFetch,
  id: string,
): Promise<AppointmentHistoryEntry[]> => json(authFetch, `/api/patients/${id}/appointments`);

export const loadVisitHistory = (authFetch: AuthFetch, id: string): Promise<VisitHistoryEntry[]> =>
  json(authFetch, `/api/patients/${id}/visits`);
