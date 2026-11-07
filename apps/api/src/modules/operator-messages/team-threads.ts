// G2a: the clinic's side of NOMED team messages (ruling D amended 2026-11-07): its threads with their derived state, starting
// one or replying to an operator message, replying, and the per-admin read marks the bell counts. RLS keeps it to the clinic.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";

export interface ThreadCaller {
  tenantId: string;
  actor: ActorContext;
}

export type TeamThreadState = "NEW" | "ANSWERED" | "CLOSED";

export interface ThreadSummary {
  id: string;
  startedBy: "TEAM" | "CLINIC";
  originMessageId: string | null;
  state: TeamThreadState;
  lastMessageAt: Date | null;
  lastBody: string | null;
  /** A team message newer than this admin's last opening of the thread: what the bell counts. */
  unread: boolean;
  createdAt: Date;
}

export interface ThreadMessage {
  id: string;
  side: "TEAM" | "CLINIC";
  /** The clinic's own author by name; a team message is the team's, never a named operator's. */
  authorName: string | null;
  body: string;
  createdAt: Date;
}

export type ThreadResult<T> = { ok: true; value: T } | { ok: false; code: "NOT_FOUND"; params: { resource: "teamThread" | "operatorMessage" } };

const NOT_FOUND = { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "teamThread" as const } };

export async function listThreads(caller: ThreadCaller): Promise<{ threads: ThreadSummary[]; unread: number }> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const threads = await tx.$queryRaw<ThreadSummary[]>`
      SELECT th.id, th.started_by::text AS "startedBy", th.origin_message_id AS "originMessageId", team_thread_state(th.id) AS state,
             last.created_at AS "lastMessageAt", last.body AS "lastBody", th.created_at AS "createdAt",
             EXISTS (SELECT 1 FROM team_thread_messages m WHERE m.thread_id = th.id AND m.side = 'TEAM'
                       AND m.created_at > COALESCE((SELECT max(r.read_at) FROM team_thread_reads r
                                                     WHERE r.thread_id = th.id AND r.user_id = ${caller.actor.userId}::uuid), '-infinity')) AS unread
        FROM team_threads th
        LEFT JOIN LATERAL (SELECT m.created_at, m.body FROM team_thread_messages m WHERE m.thread_id = th.id
                            ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last ON true
       ORDER BY last.created_at DESC NULLS LAST`;
    return { threads, unread: threads.filter((thread) => thread.unread).length };
  });
}

export async function threadMessages(caller: ThreadCaller, threadId: string): Promise<ThreadResult<ThreadMessage[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ((await tx.teamThread.findFirst({ where: { id: threadId }, select: { id: true } })) === null) return NOT_FOUND;
    const rows = await tx.teamThreadMessage.findMany({
      where: { threadId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, side: true, body: true, createdAt: true, authorUserId: true },
    });
    const names = new Map(
      (await tx.membership.findMany({ where: { userId: { in: rows.filter((r) => r.side === "CLINIC").map((r) => r.authorUserId) } }, select: { userId: true, user: { select: { fullName: true } } } }))
        .map((m) => [m.userId, m.user.fullName]),
    );
    return { ok: true as const, value: rows.map((r) => ({ id: r.id, side: r.side, body: r.body, createdAt: r.createdAt, authorName: r.side === "CLINIC" ? (names.get(r.authorUserId) ?? null) : null })) };
  });
}

/** A new thread, as the clinic: about nothing yet, or as a reply to an operator message this clinic received. */
export async function startThread(caller: ThreadCaller, input: { body: string; originMessageId?: string }): Promise<ThreadResult<{ id: string }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    if (input.originMessageId !== undefined && (await tx.operatorMessageRecipient.findFirst({ where: { messageId: input.originMessageId }, select: { id: true } })) === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "operatorMessage" as const } };
    }
    const id = uuidv7();
    await tx.teamThread.create({ data: injected({ id, startedBy: "CLINIC", originMessageId: input.originMessageId ?? null }) });
    await tx.teamThreadMessage.create({ data: injected({ id: uuidv7(), threadId: id, side: "CLINIC", authorUserId: caller.actor.userId, body: input.body }) });
    return { ok: true as const, value: { id } };
  });
}

export async function replyToThread(caller: ThreadCaller, threadId: string, body: string): Promise<ThreadResult<{ id: string }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ((await tx.teamThread.findFirst({ where: { id: threadId }, select: { id: true } })) === null) return NOT_FOUND;
    const id = uuidv7();
    await tx.teamThreadMessage.create({ data: injected({ id, threadId, side: "CLINIC", authorUserId: caller.actor.userId, body }) });
    return { ok: true as const, value: { id } };
  });
}

/** Opening a thread clears it from this admin's bell; another admin's stays until they open it too. */
export async function markThreadRead(caller: ThreadCaller, threadId: string): Promise<boolean> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ((await tx.teamThread.findFirst({ where: { id: threadId }, select: { id: true } })) === null) return false;
    await tx.teamThreadRead.create({ data: injected({ id: uuidv7(), threadId, userId: caller.actor.userId }) });
    return true;
  });
}
