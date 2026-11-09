// G2c: the console's calls for NOMED team threads across clinics (G2a) and their files (G2b). A failed read throws or returns
// null, never an empty list, so the inbox never claims to be empty when it could not be read.
import { refusedFrom, type ThreadFile } from "../operator-messages/team-threads-api.ts";
import { post, send, type Refused } from "./platform-api.ts";

export type InboxState = "NEW" | "ANSWERED" | "CLOSED";

export interface TeamInboxThread {
  id: string;
  tenantId: string;
  clinicName: string;
  state: InboxState;
  startedBy: "TEAM" | "CLINIC";
  messages: number;
  lastMessageAt: string | null;
  lastBody: string | null;
  answeredByName: string | null;
  createdAt: string;
}

export interface TeamInboxMessage {
  id: string;
  side: "TEAM" | "CLINIC";
  authorName: string;
  body: string;
  createdAt: string;
}

export async function loadTeamInbox(state?: InboxState): Promise<TeamInboxThread[]> {
  const response = await send(state === undefined ? "/platform/team-threads" : `/platform/team-threads?state=${state}`);
  if (!response.ok) throw new Error(`GET /platform/team-threads -> ${response.status}`);
  const body = (await response.json()) as { threads?: unknown };
  if (!Array.isArray(body.threads)) throw new Error("GET /platform/team-threads -> unreadable payload");
  return body.threads as TeamInboxThread[];
}

export async function loadTeamMessages(threadId: string): Promise<TeamInboxMessage[] | null> {
  const response = await send(`/platform/team-threads/${threadId}/messages`);
  return response.ok ? ((await response.json()) as { messages: TeamInboxMessage[] }).messages : null;
}

export async function loadTeamFiles(threadId: string): Promise<ThreadFile[] | null> {
  const response = await send(`/platform/team-threads/${threadId}/files`);
  return response.ok ? ((await response.json()) as { attachments: ThreadFile[] }).attachments : null;
}

export const replyAsTeam = (threadId: string, body: string): Promise<{ ok: true; id: string } | Refused> =>
  post(`/platform/team-threads/${threadId}/messages`, { body });

export const closeTeamThread = (threadId: string): Promise<{ ok: true } | Refused> => post(`/platform/team-threads/${threadId}/close`);

export async function attachAsTeam(threadId: string, messageId: string, file: File): Promise<{ ok: true } | Refused> {
  const form = new FormData();
  form.append("file", file);
  const response = await send(`/platform/team-threads/${threadId}/messages/${messageId}/files`, { method: "POST", body: form });
  return response.ok ? { ok: true } : refusedFrom(response);
}

export async function teamFileBlob(threadId: string, fileId: string): Promise<Blob | null> {
  const response = await send(`/platform/team-threads/${threadId}/files/${fileId}/content`);
  return response.ok ? response.blob() : null;
}
