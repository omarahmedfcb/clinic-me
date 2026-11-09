// A clinic admin's inbox of operator messages (BRANCHES-DESIGN §9 D; ruled 2026-11-01): the clinic's recent messages, shown to
// any current admin, including one who joined after a message was sent. The per-admin copies only record who read what.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext, type TransactionClient } from "../../prisma/with-tenant.ts";

export interface InboxCaller {
  tenantId: string;
  actor: ActorContext;
}

export interface InboxMessage {
  /** The message's id, the same for every admin of the clinic. */
  id: string;
  body: string;
  sentAt: Date;
  readAt: Date | null;
  files: { id: string; fileName: string; contentType: string; sizeBytes: number }[];
}

/** How many of the clinic's latest messages the inbox and the notice bar consider. */
export const RECENT_MESSAGES = 50;

async function recentMessages(tx: TransactionClient): Promise<{ messageId: string; body: string; sentAt: Date }[]> {
  // RLS keeps this to the bound clinic; one row per message, whichever admin's copy it came from.
  return tx.$queryRaw`
    SELECT "messageId", body, "sentAt" FROM (
      SELECT DISTINCT ON (message_id) message_id AS "messageId", body, sent_at AS "sentAt"
      FROM operator_message_recipients ORDER BY message_id, sent_at
    ) m ORDER BY "sentAt" DESC LIMIT ${RECENT_MESSAGES}`;
}

async function readsByCaller(tx: TransactionClient, userId: string, messageIds: string[]): Promise<Map<string, Date>> {
  const copies = await tx.operatorMessageRecipient.findMany({
    where: { userId, messageId: { in: messageIds } },
    select: { messageId: true, read: { select: { readAt: true } } },
  });
  return new Map(copies.flatMap((copy) => (copy.read === null ? [] : [[copy.messageId, copy.read.readAt] as const])));
}

export async function listInbox(caller: InboxCaller): Promise<{ messages: InboxMessage[]; unread: number }> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const recent = await recentMessages(tx);
    const reads = await readsByCaller(tx, caller.actor.userId, recent.map((m) => m.messageId));
    const copies = await tx.operatorMessageClinicFile.findMany({
      where: { messageId: { in: recent.map((m) => m.messageId) } },
      select: { fileId: true, messageId: true, fileName: true, contentType: true, sizeBytes: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const files = (messageId: string) => copies.filter((c) => c.messageId === messageId).map(({ fileId, fileName, contentType, sizeBytes }) => ({ id: fileId, fileName, contentType, sizeBytes }));
    const messages = recent.map((m) => ({ id: m.messageId, body: m.body, sentAt: m.sentAt, readAt: reads.get(m.messageId) ?? null, files: files(m.messageId) }));
    return { messages, unread: messages.filter((m) => m.readAt === null).length };
  });
}

/** This clinic's copy of one file of one message, or null: another clinic's file is not found, never forbidden. */
export async function clinicFileCopy(caller: InboxCaller, messageId: string, fileId: string): Promise<{ fileName: string; contentType: string; storageKey: string } | null> {
  return withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.operatorMessageClinicFile.findFirst({ where: { messageId, fileId }, select: { fileName: true, contentType: true, storageKey: true } }));
}

export async function unreadCount(caller: InboxCaller): Promise<number> {
  return (await listInbox(caller)).unread;
}

/** False when no copy of the message is in this clinic: the controller answers 404, never 403. */
export async function markRead(caller: InboxCaller, messageId: string): Promise<boolean> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const any = await tx.operatorMessageRecipient.findFirst({ where: { messageId }, select: { body: true, sentAt: true } });
    if (any === null) return false;
    // An admin who joined after the message was sent has no copy yet; the first read writes one, so who read it stays recorded.
    const mine =
      (await tx.operatorMessageRecipient.findFirst({ where: { messageId, userId: caller.actor.userId }, select: { id: true, read: { select: { id: true } } } })) ??
      { id: (await tx.operatorMessageRecipient.create({ data: injected({ id: uuidv7(), messageId, userId: caller.actor.userId, body: any.body, sentAt: any.sentAt }) })).id, read: null };
    if (mine.read === null) await tx.operatorMessageRead.create({ data: injected({ id: uuidv7(), recipientId: mine.id }) });
    return true;
  });
}
