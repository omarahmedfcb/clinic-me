// Step 8 B: clinic settings as the one writer of the clinic's external accounts. Meta's token and the bot's secret never come back;
// the webhook signing secret is handed over once, at connect and reissue, and never read back.
import type { EmbeddedSignupResult } from "../signup/meta-signup.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const JSON_HEADERS = { "content-type": "application/json" };

export interface WhatsAppConnection {
  status: "ACTIVE" | "TOKEN_INVALID" | "DISCONNECTED";
  numberMode: "NEW_NUMBER" | "COEXISTENCE";
  displayPhoneNumber: string | null;
}

export interface WhatsAppSettings {
  enabled: boolean;
  connection: WhatsAppConnection | null;
}

export interface BotCredential {
  issuedAt: string;
  issuedByName: string;
  lastUsedAt: string | null;
}

export interface SocialLinks {
  facebookUrl: string | null;
  instagramUrl: string | null;
  googleUrl: string | null;
}

export const SOCIAL_FIELDS = ["facebookUrl", "instagramUrl", "googleUrl"] as const;

export async function loadWhatsAppSettings(authFetch: AuthFetch): Promise<WhatsAppSettings | null> {
  const response = await authFetch("/api/whatsapp/connection");
  if (!response.ok) return null;
  const body = (await response.json().catch(() => ({}))) as Partial<WhatsAppSettings>;
  return { enabled: body.enabled === true, connection: body.connection ?? null };
}

/** `reason` is the server's refusal, rendered from the signup strings the console form used. */
export async function connectWhatsApp(authFetch: AuthFetch, result: EmbeddedSignupResult): Promise<{ ok: true; webhookSecret: string | null } | { ok: false; reason: string }> {
  const response = await authFetch("/api/whatsapp/connection", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(result) });
  if (response.ok) return { ok: true, webhookSecret: await signingSecretOf(response) };
  const body = (await response.json().catch(() => ({}))) as { reason?: string };
  return { ok: false, reason: body.reason ?? "UNKNOWN" };
}

export async function loadBotCredential(authFetch: AuthFetch): Promise<BotCredential | null> {
  const response = await authFetch("/api/clinic/bot-credential");
  if (!response.ok) return null;
  const body = (await response.json().catch(() => ({}))) as { credential?: BotCredential | null };
  return body.credential ?? null;
}

async function codeOf(response: Response): Promise<{ ok: true } | { ok: false; code: string }> {
  if (response.ok) return { ok: true };
  const body = (await response.json().catch(() => ({}))) as { code?: string };
  return { ok: false, code: body.code ?? "INTERNAL" };
}

async function signingSecretOf(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => ({}))) as { webhookSecret?: unknown };
  return typeof body.webhookSecret === "string" ? body.webhookSecret : null;
}

export async function reissueBotCredential(authFetch: AuthFetch): Promise<{ ok: true; webhookSecret: string | null } | { ok: false; code: string }> {
  const response = await authFetch("/api/clinic/bot-credential/reissue", { method: "POST" });
  if (!response.ok) return codeOf(response) as Promise<{ ok: false; code: string }>;
  return { ok: true, webhookSecret: await signingSecretOf(response) };
}

export async function disconnectWhatsApp(authFetch: AuthFetch): Promise<{ ok: true } | { ok: false; code: string }> {
  return codeOf(await authFetch("/api/whatsapp/connection/disconnect", { method: "POST" }));
}

export async function revokeBotCredential(authFetch: AuthFetch): Promise<{ ok: true } | { ok: false; code: string }> {
  return codeOf(await authFetch("/api/clinic/bot-credential/revoke", { method: "POST" }));
}

export async function loadSocialLinks(authFetch: AuthFetch): Promise<SocialLinks | null> {
  const response = await authFetch("/api/clinic/social-links");
  if (!response.ok) return null;
  const body = (await response.json().catch(() => ({}))) as Partial<SocialLinks>;
  return { facebookUrl: body.facebookUrl ?? null, instagramUrl: body.instagramUrl ?? null, googleUrl: body.googleUrl ?? null };
}

export async function saveSocialLinks(authFetch: AuthFetch, links: SocialLinks): Promise<{ ok: true } | { ok: false; code: string }> {
  return codeOf(await authFetch("/api/clinic/social-links", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(links) }));
}
