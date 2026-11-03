// Step 9 B: the console's operator messages (ruling D) — send to one clinic's admins or to all, read the history and,
// per message, which admin received a copy and whether they read it. Text only (Q13); never WhatsApp.
import { post, send, type Refused } from "./platform-api.ts";

export const MESSAGE_MAX = 4000;

export interface SentMessage {
  id: string;
  audience: "ONE_CLINIC" | "ALL_CLINICS";
  targetTenantId: string | null;
  targetClinicName: string | null;
  body: string;
  senderName: string;
  createdAt: string;
  clinics: number;
  recipients: number;
  reads: number;
}

export interface Recipient {
  id: string;
  tenantId: string;
  clinicName: string;
  adminName: string;
  sentAt: string;
  readAt: string | null;
}

/** Throws on a failed read: "nothing sent yet" is a claim a failed request must not make. */
export async function loadSentMessages(): Promise<SentMessage[]> {
  const response = await send("/platform/messages");
  if (!response.ok) throw new Error(`GET /platform/messages -> ${response.status}`);
  const body = (await response.json()) as { messages?: unknown };
  if (!Array.isArray(body.messages)) throw new Error("GET /platform/messages -> unreadable payload");
  return body.messages as SentMessage[];
}

export async function loadRecipients(messageId: string): Promise<Recipient[]> {
  const response = await send(`/platform/messages/${messageId}/recipients`);
  if (!response.ok) throw new Error(`GET recipients -> ${response.status}`);
  const body = (await response.json()) as { recipients?: unknown };
  if (!Array.isArray(body.recipients)) throw new Error("GET recipients -> unreadable payload");
  return body.recipients as Recipient[];
}

/** No tenantId: every active clinic. */
export const sendMessage = (input: { body: string; tenantId?: string }): Promise<{ ok: true; id: string; clinics: number; recipients: number } | Refused> =>
  post("/platform/messages", input);
