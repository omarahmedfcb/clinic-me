// G1c: the console's reads and writes for G1a and G1b — the filtered clinic list, one clinic's doctor limit, the raise queue.
import { post, send, type Refused } from "./platform-api.ts";

export const SUBSCRIPTION_STATES = ["RUNNING", "ENDING", "ENDED", "NONE", "NOT_STARTED"] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];

export interface ClinicListQuery {
  q?: string;
  status?: string;
  subscription?: string;
  whatsapp?: string;
  branches?: string;
  specialty?: string;
  city?: string;
  accountOwner?: string;
}

export interface ClinicListRow {
  tenantId: string;
  name: string;
  status: string;
  subscription: { state: SubscriptionState; startsOn: string | null; endsOn: string | null };
  size: { package: 1 | 2 | 3; maxDoctors: number; activeDoctors: number };
  lastActivity: string | null;
  whatsappEnabled: boolean;
  whatsappConnected: boolean;
  /** VACCINE_DUE reminders waiting for an approved template: a count per clinic, never a patient. */
  vaccineRemindersWaiting: number;
  activeBranches: number;
  specialties: string[];
  city: string | null;
  accountOwner: { userId: string; fullName: string } | null;
}

export interface DoctorLimitView {
  maxDoctors: number;
  activeDoctors: number;
  package: 1 | 2 | 3;
  history: { id: string; previousLimit: number; newLimit: number; reason: string; changedByName: string; changedAt: string }[];
}

export interface QueuedDoctorLimitRequest {
  id: string;
  tenantId: string;
  clinicName: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  requestedLimit: number;
  currentLimit: number;
  activeDoctors: number;
  note: string | null;
  requestedByName: string;
  createdAt: string;
  decisionReason: string | null;
}

/** Each read throws on a failed answer: an empty list is a claim, and a failed read must not make it. */
async function read<T>(path: string, pick: (body: Record<string, unknown>) => T | undefined): Promise<T> {
  const response = await send(path);
  if (!response.ok) throw new Error(`GET ${path} -> ${response.status}`);
  const value = pick((await response.json()) as Record<string, unknown>);
  if (value === undefined) throw new Error(`GET ${path} -> unreadable payload`);
  return value;
}

export function loadClinicList(query: ClinicListQuery): Promise<{ count: number; clinics: ClinicListRow[] }> {
  const params = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim() !== ""));
  return read(`/platform/clinic-list?${params.toString()}`, (body) =>
    typeof body["count"] === "number" && Array.isArray(body["clinics"]) ? (body as unknown as { count: number; clinics: ClinicListRow[] }) : undefined);
}

export const loadDoctorLimit = (tenantId: string): Promise<DoctorLimitView> =>
  read(`/platform/clinics/${tenantId}/doctor-limit`, (body) =>
    typeof body["maxDoctors"] === "number" && Array.isArray(body["history"]) ? (body as unknown as DoctorLimitView) : undefined);

export const setDoctorLimit = (tenantId: string, input: { maxDoctors: number; reason: string }): Promise<{ ok: true } | Refused> =>
  post(`/platform/clinics/${tenantId}/doctor-limit`, input);

export const loadDoctorLimitQueue = (): Promise<QueuedDoctorLimitRequest[]> =>
  read("/platform/doctor-limit-requests", (body) => (Array.isArray(body["requests"]) ? (body["requests"] as QueuedDoctorLimitRequest[]) : undefined));

export const decideDoctorLimitRequest = (requestId: string, input: { approve: boolean; reason?: string }): Promise<{ ok: true } | Refused> =>
  post(`/platform/doctor-limit-requests/${requestId}/decision`, input);
