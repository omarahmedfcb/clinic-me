// G2b: the operator attaching to the team's own message, listing a thread's files and downloading one, binding no tenant:
// the row through platform_team_attach(), whose author guard still requires the operator to have written the message.
import { uuidv7 } from "uuidv7";
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";
import { ObjectNotFound, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { checkTeamFile, tidyFileName, type AttachResult, type TeamAttachmentView, type UploadedFile } from "../operator-messages/team-attachments.ts";
import { teamKeyFor } from "../operator-messages/team-key.ts";
import { MAX_TEAM_ATTACHMENTS_PER_MESSAGE } from "../operator-messages/team-store.ts";
import { listTeamThreads } from "./platform-team-threads.ts";

interface Row extends TeamAttachmentView {
  storageKey: string;
}

async function threadFiles(actor: ActorContext, threadId: string): Promise<Row[]> {
  return withPlatformActor(actor, (tx) =>
    tx.$queryRaw<Row[]>`
      SELECT id, message_id AS "messageId", file_name AS "fileName", content_type AS "contentType", size_bytes AS "sizeBytes",
             storage_key AS "storageKey", created_at AS "createdAt"
        FROM platform_team_attachments(${threadId}::uuid)`,
  );
}

export async function listTeamAttachments(actor: ActorContext, threadId: string): Promise<TeamAttachmentView[] | null> {
  if (!(await listTeamThreads(actor)).some((row) => row.id === threadId)) return null;
  return (await threadFiles(actor, threadId)).map(({ storageKey: _key, ...view }) => view);
}

export async function attachAsTeam(actor: ActorContext, store: StorageProvider, threadId: string, messageId: string, file: UploadedFile | undefined): Promise<AttachResult<{ id: string }>> {
  const checked = checkTeamFile(file);
  if (!checked.ok) return checked;
  const thread = (await listTeamThreads(actor)).find((row) => row.id === threadId);
  if (thread === undefined) return { ok: false, code: "NOT_FOUND", params: { resource: "teamThread" } };
  if ((await threadFiles(actor, threadId)).filter((row) => row.messageId === messageId).length >= MAX_TEAM_ATTACHMENTS_PER_MESSAGE) {
    return { ok: false, code: "TOO_MANY_ATTACHMENTS", params: { limit: MAX_TEAM_ATTACHMENTS_PER_MESSAGE } };
  }
  const id = uuidv7();
  const storageKey = teamKeyFor(thread.tenantId, id, checked.extension);
  // The row first, the bytes last, in one transaction; the author guard refusing a message the operator did not write is a 404.
  try {
    await withPlatformActor(actor, async (tx) => {
      await tx.$queryRaw`SELECT platform_team_attach(${threadId}::uuid, ${messageId}::uuid, ${id}::uuid, ${tidyFileName((file as UploadedFile).originalname)},
                                                     ${checked.contentType}, ${(file as UploadedFile).buffer.byteLength}::int, ${storageKey})`;
      await store.put(storageKey, (file as UploadedFile).buffer);
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("only the message's own author")) return { ok: false, code: "NOT_FOUND", params: { resource: "teamThread" } };
    throw error;
  }
  return { ok: true, value: { id } };
}

export async function readTeamAttachment(actor: ActorContext, store: StorageProvider, threadId: string, attachmentId: string): Promise<{ fileName: string; contentType: string; bytes: Buffer } | null> {
  const row = (await threadFiles(actor, threadId)).find((file) => file.id === attachmentId);
  if (row === undefined) return null;
  try {
    return { fileName: row.fileName, contentType: row.contentType, bytes: await store.get(row.storageKey) };
  } catch (error) {
    if (error instanceof ObjectNotFound) return null;
    throw error;
  }
}
