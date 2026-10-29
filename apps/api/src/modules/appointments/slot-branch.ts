// The branch a slot token books into. A token minted before branches names none, and resolves to the
// clinic's sole active branch; with two, it is refused rather than guessed (BRANCHES-DESIGN §4.2).
import { branchContext } from "../../common/branch-context.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";

export type SlotBranch =
  | { ok: true; branchId: string }
  | { ok: false; code: "INVALID_TOKEN"; params: Record<string, never> }
  | { ok: false; code: "NOT_FOUND"; params: { resource: "branch" } };

export async function resolveSlotBranch(tx: TransactionClient, tokenBranchId: string | null): Promise<SlotBranch> {
  let branchId = tokenBranchId;
  if (branchId === null) {
    const active = await tx.branch.findMany({ where: { status: "ACTIVE" }, select: { id: true }, take: 2 });
    if (active.length !== 1) return { ok: false, code: "INVALID_TOKEN", params: {} };
    branchId = active[0]!.id;
  }
  if (!branchContext.allows(branchId)) return { ok: false, code: "NOT_FOUND", params: { resource: "branch" } };
  return { ok: true, branchId };
}
