// G2a: the operator's inbox of NOMED team threads across clinics, one thread's messages, a reply as the team and closing a
// thread. Every read and write goes through definer functions: the operator binds no tenant (platform-tenant-bindings.spec.ts).
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";

export const THREAD_STATES = ["NEW", "ANSWERED", "CLOSED"] as const;
export type ThreadState = (typeof THREAD_STATES)[number];

export interface InboxThread {
  id: string;
  tenantId: string;
  clinicName: string;
  state: ThreadState;
  startedBy: "TEAM" | "CLINIC";
  messages: number;
  lastMessageAt: Date | null;
  lastBody: string | null;
  /** Who on the team answered last; null while nobody has. */
  answeredByName: string | null;
  createdAt: Date;
}

export interface InboxMessage {
  id: string;
  side: "TEAM" | "CLINIC";
  authorName: string;
  body: string;
  createdAt: Date;
}

export async function listTeamThreads(actor: ActorContext, state?: ThreadState): Promise<InboxThread[]> {
  const threads = await withPlatformActor(actor, (tx) =>
    tx.$queryRaw<InboxThread[]>`
      SELECT id, tenant_id AS "tenantId", clinic_name AS "clinicName", state, started_by::text AS "startedBy", messages,
             last_message_at AS "lastMessageAt", last_body AS "lastBody", answered_by_name AS "answeredByName", created_at AS "createdAt"
        FROM platform_team_threads()`,
  );
  return state === undefined ? threads : threads.filter((thread) => thread.state === state);
}

export async function teamThreadMessages(actor: ActorContext, threadId: string): Promise<InboxMessage[] | null> {
  const thread = (await listTeamThreads(actor)).find((row) => row.id === threadId);
  if (thread === undefined) return null;
  return withPlatformActor(actor, (tx) =>
    tx.$queryRaw<InboxMessage[]>`
      SELECT id, side::text AS side, author_name AS "authorName", body, created_at AS "createdAt"
        FROM platform_team_thread_messages(${threadId}::uuid)`,
  );
}

/** The team's reply; null when no such thread exists. The author guard refuses anyone but an active operator. */
export async function replyAsTeam(actor: ActorContext, threadId: string, body: string): Promise<{ id: string; tenantId: string } | null> {
  const thread = (await listTeamThreads(actor)).find((row) => row.id === threadId);
  if (thread === undefined) return null;
  const rows = await withPlatformActor(actor, (tx) => tx.$queryRaw<{ id: string | null }[]>`SELECT platform_team_reply(${threadId}::uuid, ${body}) AS id`);
  const id = rows[0]?.id ?? null;
  return id === null ? null : { id, tenantId: thread.tenantId };
}

export async function closeThread(actor: ActorContext, threadId: string): Promise<{ tenantId: string } | null> {
  const thread = (await listTeamThreads(actor)).find((row) => row.id === threadId);
  if (thread === undefined) return null;
  await withPlatformActor(actor, (tx) => tx.$queryRaw`SELECT platform_team_close(${threadId}::uuid)`);
  return { tenantId: thread.tenantId };
}
