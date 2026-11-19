// The patient's WhatsApp consent as the file shows it, and its revocation with a reason (ruled 2026-11-18).
import type { Refusal } from "../../i18n/refusals.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type ConsentSource = "WHATSAPP_CHAT" | "DESK_VERBAL" | "DESK_REVOKED" | "WHATSAPP_STOP";
export interface WhatsAppConsent {
  state: "GRANTED" | "WITHDRAWN" | "NONE";
  source: ConsentSource | null; recordedBy: string | null; recordedAt: string | null; clinicTime: string | null; reason: string | null; phoneE164: string;
}

export async function loadConsent(authFetch: AuthFetch, patientId: string): Promise<WhatsAppConsent | null> {
  const response = await authFetch(`/api/patients/${encodeURIComponent(patientId)}/whatsapp-consent`);
  return response.ok ? ((await response.json()) as WhatsAppConsent) : null;
}

export async function recordConsent(authFetch: AuthFetch, patientId: string): Promise<WhatsAppConsent | null> {
  const response = await authFetch(`/api/patients/${encodeURIComponent(patientId)}/whatsapp-consent`, { method: "POST" });
  return response.ok ? ((await response.json()) as WhatsAppConsent) : null;
}

export async function revokeConsent(authFetch: AuthFetch, patientId: string, reason: string): Promise<{ ok: true; consent: WhatsAppConsent } | ({ ok: false } & Refusal)> {
  const response = await authFetch(`/api/patients/${encodeURIComponent(patientId)}/whatsapp-consent/revoke`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, consent: body as unknown as WhatsAppConsent };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "INTERNAL", params: (body["params"] as Record<string, unknown>) ?? {} };
}
