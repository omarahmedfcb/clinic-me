// LOCAL-ARCHIVE-DESIGN §5, §12: the device attachments' calls. Each one names this browser by its device key in X-Archive-Device, so the
// server can say which device holds a file and whether it is this one; no call carries or fetches a device attachment's bytes.
import { deviceKey } from "../../lib/device-key.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type Outcome<T> = { ok: true; value: T } | { ok: false; code: string; params: Record<string, unknown> };

export interface DeviceEntry {
  id: string; visitId: string | null; category: string; fileName: string; folderName: string; path: string; mimeType: string; sizeBytes: number; sha256: string;
  createdAt: string; deviceLabel: string; onThisDevice: boolean; mine: boolean; removable: boolean;
}
export interface ArchiveView { thresholdBytes: number; device: { id: string; label: string } | null; entries: DeviceEntry[] }
export interface ArchiveSummary { count: number; studies: { category: string; createdAt: string; deviceLabel: string }[] }
export interface ArchiveSettings { thresholdBytes: number; capBytes: number; devices: { id: string; label: string; entryCount: number; lastSeenAt: string; retired: boolean }[] }

const headers = (json: boolean): HeadersInit => ({ "x-archive-device": deviceKey(), ...(json ? { "content-type": "application/json" } : {}) });
const json = (body: unknown): RequestInit => ({ headers: headers(true), body: JSON.stringify(body) });

async function outcome<T>(response: Response): Promise<Outcome<T>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, value: body as T };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "INTERNAL", params: (body["params"] as Record<string, unknown> | undefined) ?? {} };
}

export const loadArchive = async (authFetch: AuthFetch, patientId: string) => outcome<ArchiveView>(await authFetch(`/api/patients/${patientId}/archive-entries`, { headers: headers(false) }));
export const registerDevice = async (authFetch: AuthFetch, label: string) => outcome<{ id: string; label: string }>(await authFetch("/api/archive/devices", { method: "POST", ...json({ label }) }));
export const recordEntry = async (authFetch: AuthFetch, patientId: string, body: Record<string, unknown>) =>
  outcome<{ id: string }>(await authFetch(`/api/patients/${patientId}/archive-entries`, { method: "POST", ...json(body) }));
export const removeEntry = async (authFetch: AuthFetch, entryId: string) => outcome<{ id: string }>(await authFetch(`/api/archive-entries/${entryId}/remove`, { method: "POST", ...json({}) }));
export const removeCloudAttachment = async (authFetch: AuthFetch, attachmentId: string) =>
  outcome<{ id: string }>(await authFetch(`/api/attachments/${attachmentId}/remove`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
export const reconnectFolder = async (authFetch: AuthFetch, entries: { id: string; sha256: string }[]) =>
  outcome<{ reconnected: number; label: string | null }>(await authFetch("/api/archive/reconnect", { method: "POST", ...json({ entries }) }));
export const loadSummary = async (authFetch: AuthFetch, patientId: string) => outcome<ArchiveSummary>(await authFetch(`/api/patients/${patientId}/archive-summary`));
export const loadArchiveSettings = async (authFetch: AuthFetch) => outcome<ArchiveSettings>(await authFetch("/api/archive/settings"));
export const saveThreshold = async (authFetch: AuthFetch, thresholdBytes: number) =>
  outcome<{ thresholdBytes: number }>(await authFetch("/api/archive/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ thresholdBytes }) }));

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
