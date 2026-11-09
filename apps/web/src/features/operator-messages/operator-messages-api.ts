// Step 8 C (ruling D, ruled 2026-11-01): the clinic admin's side of messages from the system's operator. Ids are message ids;
// any current admin sees the clinic's recent messages, and a read is recorded for the admin who marked it.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface InboxMessage {
  id: string;
  body: string;
  sentAt: string;
  readAt: string | null;
  files?: { id: string; fileName: string; contentType: string; sizeBytes: number }[];
}

export async function loadInbox(authFetch: AuthFetch): Promise<{ messages: InboxMessage[]; unread: number } | null> {
  const response = await authFetch("/api/operator-messages");
  return response.ok ? ((await response.json()) as { messages: InboxMessage[]; unread: number }) : null;
}

export async function loadUnread(authFetch: AuthFetch): Promise<number | null> {
  const response = await authFetch("/api/operator-messages/unread");
  return response.ok ? ((await response.json()) as { unread: number }).unread : null;
}

export async function operatorFileBlob(authFetch: AuthFetch, messageId: string, fileId: string): Promise<Blob | null> {
  const response = await authFetch(`/api/operator-messages/${messageId}/files/${fileId}/content`);
  return response.ok ? response.blob() : null;
}

export async function markRead(authFetch: AuthFetch, id: string): Promise<boolean> {
  return (await authFetch(`/api/operator-messages/${id}/read`, { method: "POST" })).ok;
}
