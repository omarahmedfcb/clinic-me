// Step 9: one clinic's branch limit as the operator sees it, read through definer functions: the platform binds no
// tenant to read (platform-tenant-bindings.spec.ts). Branches with the admin's choice, any unresolved grace, the history.
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";
import { listUnresolvedGraces, type UnresolvedGrace } from "./platform-branch-requests.ts";

export interface ClinicBranch {
  id: string;
  name: string;
  status: string;
  isDefault: boolean;
  /** Chosen by the clinic's admin to be suspended when the grace ends. */
  chosen: boolean;
}

export interface LimitChange {
  id: string;
  previousLimit: number;
  newLimit: number;
  reason: string;
  changedByName: string;
  changedAt: Date;
}

export interface BranchLimitView {
  maxBranches: number;
  activeBranches: number;
  grace: UnresolvedGrace | null;
  branches: ClinicBranch[];
  history: LimitChange[];
}

export async function viewBranchLimit(actor: ActorContext, tenantId: string): Promise<BranchLimitView | null> {
  const read = await withPlatformActor(actor, async (tx) => {
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId }, select: { maxBranches: true } });
    if (tenant === null) return null;
    const branches = await tx.$queryRaw<ClinicBranch[]>`
      SELECT id, name, status::text AS status, is_default AS "isDefault", chosen FROM platform_clinic_branches(${tenantId}::uuid)`;
    const history = await tx.$queryRaw<LimitChange[]>`
      SELECT id, previous_limit AS "previousLimit", new_limit AS "newLimit", reason, changed_by_name AS "changedByName", changed_at AS "changedAt"
        FROM platform_branch_limit_changes(${tenantId}::uuid)`;
    return { maxBranches: tenant.maxBranches, branches, history };
  });
  if (read === null) return null;
  const grace = (await listUnresolvedGraces(actor)).find((row) => row.tenantId === tenantId) ?? null;
  return { ...read, activeBranches: read.branches.filter((b) => b.status === "ACTIVE").length, grace };
}
