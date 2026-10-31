// The operator sets a clinic's branch limit (BRANCHES-DESIGN §9 A, step 6.1). The limit and its history row are
// written in one transaction under the clinic's row lock; lowering it suspends nothing here (step 6.3 does that).
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import type { ClinicResult } from "./platform-clinics.ts";

export interface BranchLimit {
  maxBranches: number;
  previousLimit: number;
  activeBranches: number;
}

export async function setBranchLimit(
  actor: ActorContext,
  tenantId: string,
  input: { maxBranches: number; reason: string },
): Promise<ClinicResult<BranchLimit>> {
  const reason = input.reason.trim();
  if (reason === "") return { ok: false, code: "REASON_REQUIRED", params: {} };

  return withTenant<ClinicResult<BranchLimit>>(tenantId, actor, async (tx) => {
    const locked = await tx.$queryRaw<{ max_branches: number }[]>`SELECT max_branches FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
    const previousLimit = locked[0]?.max_branches;
    if (previousLimit === undefined) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "clinic" as const } };
    if (previousLimit === input.maxBranches) {
      return { ok: false as const, code: "ALREADY_IN_THAT_STATE" as const, params: { status: String(previousLimit) } };
    }

    await tx.tenant.update({ where: { id: tenantId }, data: { maxBranches: input.maxBranches } });
    await tx.branchLimitChange.create({
      data: injected({ id: uuidv7(), previousLimit, newLimit: input.maxBranches, reason, changedBy: actor.userId }),
    });
    const activeBranches = await tx.branch.count({ where: { status: "ACTIVE" } });
    return { ok: true as const, value: { maxBranches: input.maxBranches, previousLimit, activeBranches } };
  });
}
