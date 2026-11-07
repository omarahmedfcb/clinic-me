// G2b: the team messages' own small store (Q13 answered 2026-11-01), apart from patient attachments: TEAM_MESSAGES_STORAGE_ROOT,
// or a sibling of the attachments root, never the same directory nor one inside the other. Checked when the module starts.
import { isAbsolute, relative, resolve } from "node:path";
import { LocalFilesystemStorageProvider } from "../attachments/storage/local-filesystem.provider.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";

export const TEAM_STORE_ROOT_VARIABLE = "TEAM_MESSAGES_STORAGE_ROOT";
export const TEAM_STORE = Symbol("TEAM_STORE");
/** Ruled with G2b: 5 MB a file (the CHECK holds it too), three files a message. */
export const MAX_TEAM_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_TEAM_ATTACHMENTS_PER_MESSAGE = 3;

const within = (child: string, parent: string): boolean => {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
};

export function teamStoreRoot(env: NodeJS.ProcessEnv = process.env): string {
  const attachments = (env["ATTACHMENTS_STORAGE_ROOT"] ?? "").trim();
  const explicit = (env[TEAM_STORE_ROOT_VARIABLE] ?? "").trim();
  if (explicit === "" && attachments === "") {
    throw new Error(`${TEAM_STORE_ROOT_VARIABLE} is not set, and there is no ATTACHMENTS_STORAGE_ROOT for the team store to sit beside.`);
  }
  // A server mounts a volume at the attachments root only, so a sibling there is the container's own disk, lost on recreate.
  if (explicit === "" && env["NODE_ENV"] === "production") throw new Error(`${TEAM_STORE_ROOT_VARIABLE} is required in production: point it at its own mounted volume.`);
  if (explicit !== "" && !isAbsolute(explicit)) throw new Error(`${TEAM_STORE_ROOT_VARIABLE} must be an absolute path; received "${explicit}".`);
  const root = resolve(explicit !== "" ? explicit : `${attachments}-team-messages`);
  if (attachments !== "" && (within(root, resolve(attachments)) || within(resolve(attachments), root))) {
    throw new Error(`${TEAM_STORE_ROOT_VARIABLE} must be apart from ATTACHMENTS_STORAGE_ROOT: team files never share a store with patient files.`);
  }
  return root;
}

export const createTeamStore = (env: NodeJS.ProcessEnv = process.env): StorageProvider => new LocalFilesystemStorageProvider(teamStoreRoot(env));
