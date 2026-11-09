// G2c: files on an operator send, the team threads' rules (images or PDF, 5 MB, three a send, only the sender attaches). One
// stored object per file; deliver_operator_message_file() gives each receiving clinic its own copy row.
import { uuidv7 } from "uuidv7";
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";
import { ObjectNotFound, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { operatorFileKeyFor } from "../operator-messages/team-key.ts";
import { checkTeamFile, tidyFileName, type AttachResult, type UploadedFile } from "../operator-messages/team-attachments.ts";
import { MAX_TEAM_ATTACHMENTS_PER_MESSAGE } from "../operator-messages/team-store.ts";

export interface OperatorFileView {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
}

const VIEW = { id: true, fileName: true, contentType: true, sizeBytes: true, createdAt: true } as const;
const NOT_FOUND = { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "operatorMessage" as const } };

export async function attachToBatch(actor: ActorContext, store: StorageProvider, batchId: string, file: UploadedFile | undefined): Promise<AttachResult<OperatorFileView & { clinics: number }>> {
  const checked = checkTeamFile(file);
  if (!checked.ok) return checked;
  return withPlatformActor(actor, async (tx) => {
    if ((await tx.operatorMessage.count({ where: { batchId, senderId: actor.userId } })) === 0) return NOT_FOUND;
    if ((await tx.operatorMessageFile.count({ where: { batchId } })) >= MAX_TEAM_ATTACHMENTS_PER_MESSAGE) {
      return { ok: false as const, code: "TOO_MANY_ATTACHMENTS" as const, params: { limit: MAX_TEAM_ATTACHMENTS_PER_MESSAGE } };
    }
    const id = uuidv7();
    const storageKey = operatorFileKeyFor(id, checked.extension);
    const upload = file as UploadedFile;
    const created = await tx.operatorMessageFile.create({
      data: { id, batchId, fileName: tidyFileName(upload.originalname), contentType: checked.contentType, sizeBytes: upload.buffer.byteLength, storageKey, uploadedBy: actor.userId },
      select: VIEW,
    });
    const [delivered] = await tx.$queryRaw<{ copies: number }[]>`SELECT deliver_operator_message_file(${id}::uuid) AS copies`;
    await store.put(storageKey, upload.buffer);
    return { ok: true as const, value: { ...created, clinics: delivered?.copies ?? 0 } };
  });
}

export async function filesByMessage(actor: ActorContext, messageIds: string[]): Promise<Map<string, OperatorFileView[]>> {
  return withPlatformActor(actor, async (tx) => {
    const messages = await tx.operatorMessage.findMany({ where: { id: { in: messageIds }, batchId: { not: null } }, select: { id: true, batchId: true } });
    const files = await tx.operatorMessageFile.findMany({
      where: { batchId: { in: messages.map((m) => m.batchId as string) } },
      select: { ...VIEW, batchId: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return new Map(messages.map((m) => [m.id, files.filter((f) => f.batchId === m.batchId).map(({ batchId: _batch, ...view }) => view)]));
  });
}

export async function readOperatorFile(actor: ActorContext, store: StorageProvider, fileId: string): Promise<{ fileName: string; contentType: string; bytes: Buffer } | null> {
  const row = await withPlatformActor(actor, (tx) => tx.operatorMessageFile.findFirst({ where: { id: fileId }, select: { fileName: true, contentType: true, storageKey: true } }));
  if (row === null) return null;
  try {
    return { fileName: row.fileName, contentType: row.contentType, bytes: await store.get(row.storageKey) };
  } catch (error) {
    if (error instanceof ObjectNotFound) return null;
    throw error;
  }
}
