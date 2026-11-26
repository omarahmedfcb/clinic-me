// LOCAL-ARCHIVE-DESIGN §12: re-pick the archive folder and reconnect its sidecars to this device by id and hash; shared by the banner
// and by the viewer's line on an entry held on another device, so a doctor whose site data was cleared recovers either way.
import type { TranslationKey } from "../../i18n/strings.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { chooseRoot, clinicFolder, readSidecars } from "./archive-disk.ts";
import { reconnectFolder, type DeviceEntry } from "./archive-api.ts";
import type { Viewing } from "./AttachmentViewer.tsx";
import type { DirHandleLike, FileSystemAccess } from "./file-system.ts";
import type { Clinic, useArchive } from "./useArchive.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type T = (key: TranslationKey) => string;
export type Reconnected = { root: DirHandleLike | null; count: number; ids: string[]; message: string };

export async function reconnectHere(fs: FileSystemAccess, clinic: Clinic, authFetch: AuthFetch, t: T): Promise<Reconnected> {
  const root = await chooseRoot(fs);
  if (root === null) return { root: null, count: 0, ids: [], message: t("archive.permissionDenied") };
  const sidecars = await readSidecars(await clinicFolder(root, clinic.tenantId, clinic.name), clinic.tenantId);
  const ids = sidecars.map((sidecar) => sidecar.id);
  const result = sidecars.length === 0 ? null : await reconnectFolder(authFetch, sidecars);
  if (result === null) return { root, count: 0, ids, message: t("archive.reconnectedNone") };
  if (!result.ok) return { root, count: 0, ids, message: refusalText(t, result.code, result.params) };
  const count = result.value.reconnected;
  const message = count === 0 ? t("archive.reconnectedNone") : t("archive.reconnected").replace("{count}", String(count)).replace("{label}", result.value.label ?? "");
  return { root, count, ids, message };
}

/** The viewer's line: on success the entry reopens as this device's; otherwise the reason is said in the viewer. */
export async function reconnectFromViewer(archive: ReturnType<typeof useArchive>, authFetch: AuthFetch, t: T, entry: DeviceEntry, open: (viewing: Viewing) => void): Promise<string | null> {
  const done = await reconnectHere(archive.fs, archive.clinic, authFetch, t);
  await archive.reload();
  if (done.root === null || done.count === 0 || !done.ids.includes(entry.id)) return done.message;
  open({ source: "device", entry: { ...entry, onThisDevice: true }, root: done.root, clinic: archive.clinic });
  return null;
}
