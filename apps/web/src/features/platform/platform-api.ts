// The platform console's view of the API — pilot-readiness 0b–0f. Its own login and its own token:
// the operator holds no membership, so nothing here goes through the clinic session.

export interface PlanLine {
  doctors: number;
  monthlyMinor: number;
  includedMessages: number;
  setupMinor: number;
}

export interface Clinic {
  tenantId: string;
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  status: string;
  suspensionReason: string | null;
  createdAt: string;
  lastActivity: string | null;
  patients: number;
  doctors: number;
  staff: number;
  appointmentsThisMonth: number;
  plan: PlanLine;
  /**
   * Who a temporary password may be issued to — ADMIN and OWNER only.
   *
   * A doctor is not in this list, because the server's own function does not return one: their login
   * is the one that reaches clinical content. So the screen offers no button that would be refused.
   */
  admins: { userId: string; fullName: string; role: string }[];
}

export interface NewClinicInput {
  name: string;
  slug: string;
  timezone: string;
  /** ISO 3166-1 alpha-2. The clinic's own phone-parsing hint (ARCHITECTURE.md §18b). */
  country: "EG" | "SA" | "AE";
  currency: string;
  address: string;
  phone: string;
  adminFullName: string;
  adminPhone: string;
}

type Refused = { ok: false; code: string; params: Record<string, unknown> };

async function refusal(response: Response): Promise<Refused> {
  const body: unknown = await response.json().catch(() => null);
  const shape = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  return {
    ok: false,
    code: typeof shape["code"] === "string" ? (shape["code"] as string) : "INTERNAL",
    params: (shape["params"] as Record<string, unknown>) ?? {},
  };
}

/**
 * The operator's token lives in memory for the tab's lifetime and is never written to storage.
 *
 * A clinic session persists because a receptionist works a whole day in one; the operator signs in,
 * does one thing and leaves, and a token in `localStorage` on a laptop that also browses the web is
 * a worse trade for the account that can create and suspend clinics.
 */
let token: string | null = null;

export const platformToken = {
  get: (): string | null => token,
  set: (next: string | null): void => {
    token = next;
  },
};

async function send(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`/api${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...(init?.body === undefined ? {} : { "content-type": "application/json" }),
    },
  });
}

export async function platformLogin(
  identifier: string,
  password: string,
): Promise<{ ok: true; fullName: string } | Refused> {
  const response = await fetch("/api/platform/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  if (!response.ok) return refusal(response);
  const body = (await response.json()) as { accessToken: string; fullName: string };
  token = body.accessToken;
  return { ok: true, fullName: body.fullName };
}

/** Throws rather than answering with an empty list: "you operate no clinics" is a claim. */
export async function loadClinics(): Promise<Clinic[]> {
  const response = await send("/platform/clinics");
  if (!response.ok) throw new Error(`GET /platform/clinics -> ${response.status}`);
  const body = (await response.json()) as { clinics?: Clinic[] };
  if (!Array.isArray(body.clinics)) throw new Error("GET /platform/clinics -> unreadable payload");
  return body.clinics;
}

export async function createClinic(
  input: NewClinicInput,
): Promise<{ ok: true; tenantId: string; adminUserId: string; temporaryPassword: string } | Refused> {
  const response = await send("/platform/clinics", { method: "POST", body: JSON.stringify(input) });
  if (!response.ok) return refusal(response);
  const body = (await response.json()) as { tenantId: string; adminUserId: string; temporaryPassword: string };
  return { ok: true, ...body };
}

export async function setSuspension(
  tenantId: string,
  input: { suspended: boolean; reason?: string },
): Promise<{ ok: true; status: string } | Refused> {
  const response = await send(`/platform/clinics/${tenantId}/suspension`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!response.ok) return refusal(response);
  return { ok: true, status: ((await response.json()) as { status: string }).status };
}

export async function resetAdminPassword(
  tenantId: string,
  userId: string,
): Promise<{ ok: true; fullName: string; temporaryPassword: string } | Refused> {
  const response = await send(`/platform/clinics/${tenantId}/admins/${userId}/password`, {
    method: "POST",
  });
  if (!response.ok) return refusal(response);
  const body = (await response.json()) as { fullName: string; temporaryPassword: string };
  return { ok: true, ...body };
}
