// LOCAL-ARCHIVE-DESIGN §12: before the visit is completed, the doctor who attached a file removes it from the visit; the row is kept,
// marked with who and when, and the stored file left alone. The database refuses any other removal, so a race reads like the rule.
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import { ok, refused, type ArchiveCaller, type ArchiveResult } from "../archive/archive-shared.ts";

export async function withRemovable<T extends { visitId: string | null; uploadedByUserId: string }>(tx: TransactionClient, rows: T[], userId: string): Promise<(T & { removable: boolean })[]> {
  const visitIds = [...new Set(rows.filter((r) => r.uploadedByUserId === userId && r.visitId !== null).map((r) => r.visitId!))];
  const drafts = visitIds.length === 0 ? [] : await tx.visit.findMany({ where: { id: { in: visitIds }, status: "DRAFT", ...visitScope({ actor: { userId } }) }, select: { id: true } });
  const open = new Set(drafts.map((d) => d.id));
  return rows.map((row) => ({ ...row, removable: row.uploadedByUserId === userId && row.visitId !== null && open.has(row.visitId) }));
}

export function removalRefusal(error: unknown): ArchiveResult<never> | null {
  const text = `${(error as Error | null)?.message ?? ""} ${JSON.stringify((error as { meta?: unknown }).meta ?? null)}`;
  if (text.includes("attachment_removed_before_completion")) return refused("ALREADY_COMPLETED");
  if (text.includes("attachment_removed_by_uploader")) return refused("NOT_PERMITTED");
  if (text.includes("attachment_removed_once")) return refused("ALREADY_IN_THAT_STATE");
  return null;
}

type Row = { visitId: string | null; uploadedByUserId: string; removedAt: Date | null } | null;
export async function checkRemovable(tx: TransactionClient, row: Row, userId: string, resource: "attachment" | "archiveEntry"): Promise<ArchiveResult<never> | null> {
  if (row === null) return refused("NOT_FOUND", { resource });
  if (row.removedAt !== null) return refused("ALREADY_IN_THAT_STATE");
  if (row.uploadedByUserId !== userId) return refused("NOT_PERMITTED");
  const draft = row.visitId === null ? null : await tx.visit.findFirst({ where: { id: row.visitId, status: "DRAFT", ...visitScope({ actor: { userId } }) }, select: { id: true } });
  return draft === null ? refused("ALREADY_COMPLETED") : null;
}

export async function removeAttachment(caller: ArchiveCaller, attachmentId: string, now: Date): Promise<ArchiveResult<{ id: string }>> {
  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      const row = await tx.attachment.findFirst({ where: { id: attachmentId }, select: { visitId: true, uploadedByUserId: true, removedAt: true } });
      const refusal = await checkRemovable(tx, row, caller.actor.userId, "attachment");
      if (refusal !== null) return refusal;
      await tx.attachment.update({ where: { id: attachmentId }, data: { removedAt: now, removedByUserId: caller.actor.userId } });
      return ok({ id: attachmentId });
    });
  } catch (error) {
    const known = removalRefusal(error);
    if (known !== null) return known;
    throw error;
  }
}
