// G2c: the clinic admin's calls for NOMED team threads (G2a) and their files (G2b). Refusals carry the code up; the screen
// owns the sentence. A failed read returns null, never an empty list, so "no conversations" is never said by mistake.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type ThreadState = "NEW" | "ANSWERED" | "CLOSED";
export type Refused = { ok: false; code: string; params: Record<string, unknown> };

export interface ThreadSummary {
  id: string;
  startedBy: "TEAM" | "CLINIC";
  originMessageId: string | null;
  state: ThreadState;
  lastMessageAt: string | null;
  lastBody: string | null;
  unread: boolean;
  createdAt: string;
}

export interface ThreadMessage {
  id: string;
  side: "TEAM" | "CLINIC";
  authorName: string | null;
  body: string;
  createdAt: string;
}

export interface ThreadFile {
  id: string;
  messageId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

/** A file one byte past the cap is cut by the upload layer with its own 413, which carries no code. */
export async function refusedFrom(response: Response): Promise<Refused> {
  if (response.status === 413) return { ok: false, code: "TOO_LARGE", params: {} };
  const body: unknown = await response.json().catch(() => null);
  const record = typeof body === "object" && body !== null ? (body as { code?: unknown; params?: unknown }) : {};
  return {
    ok: false,
    code: typeof record.code === "string" ? record.code : "INTERNAL",
    params: typeof record.params === "object" && record.params !== null ? (record.params as Record<string, unknown>) : {},
  };
}

async function readJson<T>(authFetch: AuthFetch, path: string): Promise<T | null> {
  const response = await authFetch(path);
  return response.ok ? ((await response.json()) as T) : null;
}

export const loadThreads = (authFetch: AuthFetch) => readJson<{ threads: ThreadSummary[]; unread: number }>(authFetch, "/api/team-threads");

export async function loadThreadMessages(authFetch: AuthFetch, threadId: string): Promise<ThreadMessage[] | null> {
  return (await readJson<{ messages: ThreadMessage[] }>(authFetch, `/api/team-threads/${threadId}/messages`))?.messages ?? null;
}

export async function loadThreadFiles(authFetch: AuthFetch, threadId: string): Promise<ThreadFile[] | null> {
  return (await readJson<{ attachments: ThreadFile[] }>(authFetch, `/api/team-threads/${threadId}/files`))?.attachments ?? null;
}

async function postJson(authFetch: AuthFetch, path: string, body?: unknown): Promise<{ ok: true; id: string } | Refused> {
  const response = await authFetch(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
  if (!response.ok) return refusedFrom(response);
  const text = await response.text();
  return { ok: true, id: text === "" ? "" : ((JSON.parse(text) as { id?: string }).id ?? "") };
}

/** Starts a thread on nothing, or as a reply to an operator message this clinic received. */
export const startThread = (authFetch: AuthFetch, body: string, originMessageId?: string) =>
  postJson(authFetch, "/api/team-threads", originMessageId === undefined ? { body } : { body, originMessageId });

export const replyToThread = (authFetch: AuthFetch, threadId: string, body: string) =>
  postJson(authFetch, `/api/team-threads/${threadId}/messages`, { body });

export const markThreadRead = async (authFetch: AuthFetch, threadId: string): Promise<boolean> =>
  (await authFetch(`/api/team-threads/${threadId}/read`, { method: "POST" })).ok;

/** No content-type header: the browser writes the multipart boundary itself. */
export async function attachFile(authFetch: AuthFetch, threadId: string, messageId: string, file: File): Promise<{ ok: true } | Refused> {
  const form = new FormData();
  form.append("file", file);
  const response = await authFetch(`/api/team-threads/${threadId}/messages/${messageId}/files`, { method: "POST", body: form });
  return response.ok ? { ok: true } : refusedFrom(response);
}

export async function fileBlob(authFetch: AuthFetch, threadId: string, fileId: string): Promise<Blob | null> {
  const response = await authFetch(`/api/team-threads/${threadId}/files/${fileId}/content`);
  return response.ok ? response.blob() : null;
}
