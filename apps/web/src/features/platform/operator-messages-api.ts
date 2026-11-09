// Step 9 B and G2c: the console's operator messages — send to chosen clinics or one, with up to three images or PDFs a send,
// read the history with each message's files and, per message, which admin received a copy and whether they read it.
import { refusedFrom } from "../operator-messages/team-threads-api.ts";
import { post, send, type Refused } from "./platform-api.ts";

export const MESSAGE_MAX = 4000;

export interface MessageFile {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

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
  files?: MessageFile[];
}

export interface Recipient {
  id: string;
  tenantId: string;
  clinicName: string;
  adminName: string;
  sentAt: string;
  readAt: string | null;
}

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

export type Sent = { ok: true; batchId: string; clinics: number; recipients: number };

export const sendMessage = (input: { body: string; tenantId: string }): Promise<Sent | Refused> => post("/platform/messages", input);

export const sendToClinics = (input: { body: string; tenantIds: string[] }): Promise<Sent | Refused> => post("/platform/messages/to-clinics", input);

/** One upload per file, shared by every clinic of the send. */
export async function attachToSend(batchId: string, file: File): Promise<{ ok: true } | Refused> {
  const form = new FormData();
  form.append("file", file);
  const response = await send(`/platform/messages/batches/${batchId}/files`, { method: "POST", body: form });
  return response.ok ? { ok: true } : refusedFrom(response);
}

export async function operatorFileBlob(fileId: string): Promise<Blob | null> {
  const response = await send(`/platform/messages/files/${fileId}/content`);
  return response.ok ? response.blob() : null;
}
