// G2b: attaching an image or PDF to the clinic's own message, listing a thread's files and downloading one. The bytes are
// checked before anything is stored (sniffed, never the declared type) and go to the team store, never the attachments store.
import { uuidv7 } from "uuidv7";
import type { RefusalCode, RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { sniff } from "../attachments/domain/sniff.ts";
import { ObjectNotFound, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { teamKeyFor } from "./team-key.ts";
import { MAX_TEAM_ATTACHMENT_BYTES, MAX_TEAM_ATTACHMENTS_PER_MESSAGE } from "./team-store.ts";
import type { ThreadCaller } from "./team-threads.ts";

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

export interface TeamAttachmentView {
  id: string;
  messageId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
}

export type AttachResult<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; params: RefusalParams };

/** What the bytes are, or why they are refused: shared by the clinic's and the operator's upload. */
export function checkTeamFile(file: UploadedFile | undefined): { ok: true; contentType: string; extension: string } | { ok: false; code: RefusalCode; params: RefusalParams } {
  if (file === undefined) return { ok: false, code: "NO_FILE_UPLOADED", params: {} };
  if (file.buffer.byteLength > MAX_TEAM_ATTACHMENT_BYTES) {
    return { ok: false, code: "TOO_LARGE", params: { limit: MAX_TEAM_ATTACHMENT_BYTES, actual: file.buffer.byteLength } };
  }
  const sniffed = sniff(file.buffer);
  if (!sniffed.ok) return { ok: false, code: sniffed.reason === "EMPTY" ? "EMPTY_FILE" : sniffed.reason === "HEIC" ? "HEIC_NOT_CONVERTED" : "UNSUPPORTED_TYPE", params: {} };
  return { ok: true, contentType: sniffed.mimeType, extension: sniffed.extension };
}

export const tidyFileName = (name: string): string => (name.trim().slice(0, 200) || "file");

const VIEW = { id: true, messageId: true, fileName: true, contentType: true, sizeBytes: true, createdAt: true } as const;

export async function attachToMessage(caller: ThreadCaller, store: StorageProvider, threadId: string, messageId: string, file: UploadedFile | undefined): Promise<AttachResult<TeamAttachmentView>> {
  const checked = checkTeamFile(file);
  if (!checked.ok) return checked;
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    // Only one's own message: another admin's, or the team's, reads as not found (the trigger refuses it too).
    const message = await tx.teamThreadMessage.findFirst({ where: { id: messageId, threadId, authorUserId: caller.actor.userId }, select: { id: true } });
    if (message === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "teamThread" as const } };
    if ((await tx.teamThreadAttachment.count({ where: { messageId } })) >= MAX_TEAM_ATTACHMENTS_PER_MESSAGE) {
      return { ok: false as const, code: "TOO_MANY_ATTACHMENTS" as const, params: { limit: MAX_TEAM_ATTACHMENTS_PER_MESSAGE } };
    }
    const id = uuidv7();
    const storageKey = teamKeyFor(caller.tenantId, id, checked.extension);
    // The row first, the bytes last, in one transaction: a failed store rolls the row back, a refused row stores nothing.
    const created = await tx.teamThreadAttachment.create({
      data: injected({ id, threadId, messageId, fileName: tidyFileName((file as UploadedFile).originalname), contentType: checked.contentType, sizeBytes: (file as UploadedFile).buffer.byteLength, storageKey, uploadedBy: caller.actor.userId }),
      select: VIEW,
    });
    await store.put(storageKey, (file as UploadedFile).buffer);
    return { ok: true as const, value: created };
  });
}

export async function listThreadAttachments(caller: ThreadCaller, threadId: string): Promise<TeamAttachmentView[]> {
  return withTenant(caller.tenantId, caller.actor, (tx) => tx.teamThreadAttachment.findMany({ where: { threadId }, select: VIEW, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
}

export async function readThreadAttachment(caller: ThreadCaller, store: StorageProvider, threadId: string, attachmentId: string): Promise<{ fileName: string; contentType: string; bytes: Buffer } | null> {
  const row = await withTenant(caller.tenantId, caller.actor, (tx) => tx.teamThreadAttachment.findFirst({ where: { id: attachmentId, threadId }, select: { fileName: true, contentType: true, storageKey: true } }));
  if (row === null) return null;
  try {
    return { fileName: row.fileName, contentType: row.contentType, bytes: await store.get(row.storageKey) };
  } catch (error) {
    if (error instanceof ObjectNotFound) return null;
    throw error;
  }
}
