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

export type PolicyStanding = "ACTIVE" | "LAPSED" | "FUTURE";

export interface PatientInsuranceBadge {
  insurerName: string;
  standing: PolicyStanding;
}

export interface RecentPatient extends PatientSummary {
  /** Start of the most recent COMPLETED appointment. `null` means never seen, not "unknown". */
  lastSeenAt: string | null;
  /**
   * `null` means **no policy is recorded** — which is not the same as one that has lapsed, and the
   * list has to show those differently or reception cannot act on either.
   */
  insurance: PatientInsuranceBadge | null;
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

/**
 * A patient's insurance, partitioned by standing — `GET /patients/:id/insurance`.
 *
 * The endpoint has existed since Phase 3 Q18 and no screen called it; the detail page loaded four
 * things and this was not one of them. Added 2026-09-05 by ruling.
 *
 * `active` is a **list**, not a single policy: a patient may genuinely hold a government scheme and
 * an employer's at once, which the schema permits deliberately. The screen shows what it finds and
 * does not pick a winner — picking one would be this system deciding which insurer to bill.
 */
export interface Coverage {
  coverageId: string;
  policyId: string;
  insurerName: string;
  policyNumber: string;
  policyholderName: string;
  relationshipToPolicyholder: string;
  validFrom: string;
  validTo: string | null;
  standing: PolicyStanding;
}

export interface PatientCoverage {
  /** The day the question was asked, on the clinic's calendar. Echoed so the screen can say "as of". */
  asOf: string;
  active: Coverage[];
  lapsed: Coverage[];
  future: Coverage[];
}

export async function loadInsurance(
  authFetch: AuthFetch,
  patientId: string,
): Promise<PatientCoverage | null> {
  const response = await authFetch(`/api/patients/${patientId}/insurance`);
  // 403 is the expected answer for a role without `patients.write`, not an error worth surfacing:
  // the block simply does not render. Treating it as a failure would blank the whole page for a
  // caller who is entitled to everything else on it.
  if (response.status === 403) return null;
  if (!response.ok) throw new Error(`GET insurance -> ${response.status}`);
  return (await response.json()) as PatientCoverage;
}
