// Branch scope for a schedule exception (BRANCHES-DESIGN §4.4). One with no branch reaches every
// branch, so in a multi-branch clinic only a scope covering them all may write it.
import type { ScheduleExceptionType } from "../../generated/prisma/client.ts";
import { branchContext } from "../../common/branch-context.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import type { ScheduleWriteResult } from "./schedules.service.ts";

type Refusal = Extract<ScheduleWriteResult, { ok: false }>;

export async function refuseExceptionBranch(
  tx: TransactionClient,
  type: ScheduleExceptionType,
  branchId: string | null,
): Promise<Refusal | null> {
  if (branchId !== null) {
    const exists = (await tx.branch.count({ where: { id: branchId } })) > 0;
    return exists && branchContext.allows(branchId)
      ? null
      : { ok: false, code: "NOT_FOUND", params: { resource: "branch" } };
  }

  const active = await tx.branch.findMany({ where: { status: "ACTIVE" }, select: { id: true } });
  if (active.length <= 1) return null;
  if (type === "EXTRA_AVAILABILITY") return { ok: false, code: "BRANCH_REQUIRED", params: {} };
  if (!active.every((b) => branchContext.allows(b.id))) return { ok: false, code: "SCOPE_TOO_NARROW", params: {} };
  return null;
}
