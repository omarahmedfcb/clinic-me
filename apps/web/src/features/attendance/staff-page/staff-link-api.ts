// ATTENDANCE-DESIGN v2 §2-4: the staff page's calls. No login: the token in the address and this device's key, made once and kept in
// this browser, are the only key; another device, or this one after its data is cleared, is refused and asks the clinic for a new link.
export type Outcome<T> = { ok: true; value: T } | { ok: false; code: string; params: Record<string, unknown> };

export interface StaffHome {
  fullName: string; branchName: string; consented: boolean; consentVersion: string; enrolled: boolean; descriptor: number[] | null; threshold: number;
  shift: { start: string; end: string }; open: boolean; sessions: { inAt: string; outAt: string | null; faceMismatch: boolean }[];
  requests: { id: string; kind: "LEAVE" | "LATE"; clinicDate: string; expectedTime: string | null; note: string | null; status: "PENDING" | "APPROVED" | "REJECTED"; decisionNote: string | null }[];
  history: { id: string; kind: string; state: string | null; clinicDate: string; at: string | null; withdrawsMarkId: string | null; note: string | null; by: string; createdAt: string }[];
}

const DEVICE_KEY = "nomed.attendance-device";
let ephemeral: string | null = null;

const randomKey = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export function deviceKey(): string {
  try {
    const stored = window.localStorage.getItem(DEVICE_KEY);
    if (stored !== null && /^[A-Za-z0-9_-]{43}$/.test(stored)) return stored;
    const made = randomKey();
    window.localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    ephemeral ??= randomKey();
    return ephemeral;
  }
}

export const isStaffLinkPath = (): boolean => window.location.pathname.startsWith("/w/");
export const tokenFromPath = (path = window.location.pathname): string | null => /^\/w\/([A-Za-z0-9_-]{43})\/?$/.exec(path)?.[1] ?? null;

async function call<T>(token: string, method: string, path: string, body?: unknown): Promise<Outcome<T>> {
  try {
    const response = await fetch(`/api/public/staff-link/${token}${path}`, {
      method, headers: { "x-staff-device": deviceKey(), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok) return { ok: true, value: parsed as T };
    return { ok: false, code: typeof parsed["code"] === "string" ? parsed["code"] : response.status === 429 ? "THROTTLED" : "UNKNOWN", params: (parsed["params"] as Record<string, unknown>) ?? {} };
  } catch {
    return { ok: false, code: "NETWORK", params: {} };
  }
}

export const loadHome = (token: string) => call<StaffHome>(token, "GET", "");
export const giveConsent = (token: string) => call<{ consented: true }>(token, "POST", "/consent");
export const enrolFace = (token: string, photo: string, descriptor: number[]) => call<{ enrolled: true }>(token, "POST", "/enrol", { photo, descriptor });
export const sendRequest = (token: string, body: { kind: "LEAVE" | "LATE"; clinicDate: string; expectedTime?: string; note?: string }) => call<{ id: string }>(token, "POST", "/requests", body);
export interface PressBody {
  direction: "IN" | "OUT"; location: { kind: string; latitude?: number; longitude?: number; accuracyM?: number }; camera: "GRANTED" | "REFUSED";
  face: { found: boolean; distance: number | null }; selfie: string | null;
}
export const pressButton = (token: string, body: PressBody) => call<{ direction: "IN" | "OUT"; at: string; distanceM: number; faceMatch: string }>(token, "POST", "/press", body);
