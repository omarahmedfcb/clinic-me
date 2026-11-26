// LOCAL-ARCHIVE-DESIGN §2-3, §12: the archive folder and its kept permission, one subfolder per clinic, a file streamed in with its SHA-256
// and a sidecar written last, the sidecars read back to reconnect, and a file opened only after its bytes hash to the record.
import type { DirHandleLike, FileHandleLike, FileSystemAccess } from "./file-system.ts";
import { Sha256 } from "./sha256.ts";

export const ROOT_NAME = "NOMED Archive";
export const SIDECAR = "nomed-entry.json";
const CHUNK = 4 * 1024 * 1024;

export type RootState = "unsupported" | "none" | "prompt" | "granted" | "denied";
export interface Written { folderName: string; fileName: string; path: string; mimeType: string; sha256: string; sizeBytes: number }

export async function rootState(fs: FileSystemAccess): Promise<RootState> {
  if (!fs.supported) return "unsupported";
  const root = await fs.store.load();
  return root === null ? "none" : await root.queryPermission({ mode: "readwrite" });
}

export async function keptRoot(fs: FileSystemAccess, ask: boolean): Promise<DirHandleLike | null> {
  if (!fs.supported) return null;
  const root = await fs.store.load();
  if (root === null) return null;
  const state = await root.queryPermission({ mode: "readwrite" });
  if (state === "granted") return root;
  if (state === "prompt" && ask) return (await root.requestPermission({ mode: "readwrite" })) === "granted" ? root : null;
  return null;
}

export async function chooseRoot(fs: FileSystemAccess): Promise<DirHandleLike | null> {
  const picked = await fs.pickArchiveRoot();
  if (picked === null) return null;
  const root = picked.name === ROOT_NAME ? picked : await picked.getDirectoryHandle(ROOT_NAME, { create: true });
  await fs.store.save(root);
  return root;
}

const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Clinic";

export async function clinicFolder(root: DirHandleLike, tenantId: string, clinicName: string): Promise<DirHandleLike> {
  const suffix = `(${tenantId.slice(0, 8)})`;
  for await (const child of root.values()) if (child.kind === "directory" && child.name.endsWith(suffix)) return child;
  return root.getDirectoryHandle(`${safe(clinicName)} ${suffix}`, { create: true });
}

async function copy(file: File, into: FileHandleLike, hasher: Sha256): Promise<void> {
  const out = await into.createWritable();
  for (let at = 0; at < file.size; at += CHUNK) {
    const chunk = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer());
    hasher.update(chunk);
    await out.write(chunk);
  }
  await out.close();
}

async function hashOf(file: File): Promise<string> {
  const hasher = new Sha256();
  for (let at = 0; at < file.size; at += CHUNK) hasher.update(new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer()));
  return hasher.hex();
}

export async function writeFile(clinic: DirHandleLike, file: File, meta: { id: string; tenantId: string; day: string }): Promise<Written> {
  const folderName = `${meta.day} ${meta.id.slice(0, 8)}`;
  const dir = await clinic.getDirectoryHandle(folderName, { create: true });
  const hasher = new Sha256();
  await copy(file, await dir.getFileHandle(file.name, { create: true }), hasher);
  const written = { folderName, fileName: file.name, path: `${ROOT_NAME}/${clinic.name}/${folderName}/${file.name}`, mimeType: file.type, sha256: hasher.hex(), sizeBytes: file.size };
  const sidecar = await (await dir.getFileHandle(SIDECAR, { create: true })).createWritable();
  await sidecar.write(JSON.stringify({ entryId: meta.id, tenantId: meta.tenantId, ...written }));
  await sidecar.close();
  return written;
}

export async function readSidecars(clinic: DirHandleLike, tenantId: string): Promise<{ id: string; sha256: string }[]> {
  const found: { id: string; sha256: string }[] = [];
  for await (const child of clinic.values()) {
    if (child.kind !== "directory") continue;
    try {
      const body = JSON.parse(await (await (await child.getFileHandle(SIDECAR)).getFile()).text()) as { entryId?: unknown; tenantId?: unknown; sha256?: unknown };
      if (typeof body.entryId === "string" && typeof body.sha256 === "string" && body.tenantId === tenantId) found.push({ id: body.entryId, sha256: body.sha256 });
    } catch {
      continue;
    }
  }
  return found;
}

export type Opened = { kind: "file"; file: File } | { kind: "path" } | { kind: "missing" } | { kind: "changed" };
const VIEWABLE = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/;

export async function openFile(clinic: DirHandleLike, entry: { folderName: string; fileName: string; sha256: string }): Promise<Opened> {
  let file: File;
  try { file = await (await (await clinic.getDirectoryHandle(entry.folderName)).getFileHandle(entry.fileName)).getFile(); } catch { return { kind: "missing" }; }
  if ((await hashOf(file)) !== entry.sha256) return { kind: "changed" };
  return VIEWABLE.test(file.type) ? { kind: "file", file } : { kind: "path" };
}
