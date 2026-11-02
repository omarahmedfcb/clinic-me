// Which branches a membership may act in, and which one `X-Branch-Id` selects (BRANCHES-DESIGN §4.1).
// Pure: the interceptor loads the facts, this decides; `null` from selectBranch is answered with 404.

export type BranchScope = "ALL" | "SELECTED" | "SCHEDULED";

export const ALL_BRANCHES = "all";

export interface BranchFacts {
  scope: BranchScope;
  /** Every branch the clinic has ever had, suspended included: Q9 (ruled 2026-11-01) keys multi-branch on this, not on ACTIVE. */
  branchCount?: number;
  activeBranchIds: readonly string[];
  defaultBranchId: string;
  memberBranchIds: readonly string[];
  scheduledBranchIds: readonly string[];
}

export interface TemplateSpan {
  branchId: string;
  validFrom: string;
  validTo: string | null;
}

export interface BranchSelection {
  /** The write set: active branches only. Empty when a suspended branch is selected, which is read-only. */
  allowed: string[];
  selected: string;
  isMultiBranch: boolean;
  /** Set when `X-Branch-Id` names a suspended branch the caller may read (Q9): reads only, no write anywhere in the request. */
  readOnly?: true;
}

export function scheduledTemplateBranches(templates: readonly TemplateSpan[], today: string): string[] {
  const notEnded = templates.filter((t) => t.validTo === null || t.validTo >= today);
  return [...new Set(notEnded.map((t) => t.branchId))];
}

export function allowedBranches(facts: BranchFacts): string[] {
  const active = facts.activeBranchIds;
  if (active.length <= 1) return [...active];
  if (facts.scope === "ALL") return [...active];
  const listed = facts.scope === "SELECTED" ? facts.memberBranchIds : facts.scheduledBranchIds;
  const allowed = active.filter((id) => listed.includes(id));
  if (allowed.length > 0) return allowed;
  return [active.includes(facts.defaultBranchId) ? facts.defaultBranchId : active[0]!];
}

/** A suspended branch, readable for its history before `suspendedAt`, never writable (ruled 2026-10-30). */
export interface SuspendedBranch {
  id: string;
  suspendedAt: Date;
}

/** The suspended branches a scope may read: every one for ALL, else those it names or was scheduled in. */
export function readableSuspended(
  scope: BranchScope,
  suspended: readonly SuspendedBranch[],
  memberBranchIds: readonly string[],
  everScheduledBranchIds: readonly string[],
): SuspendedBranch[] {
  if (scope === "ALL") return [...suspended];
  const listed = scope === "SELECTED" ? memberBranchIds : everScheduledBranchIds;
  return suspended.filter((b) => listed.includes(b.id));
}

export function selectBranch(
  facts: BranchFacts,
  header: string | undefined,
  readableSuspendedIds: readonly string[] = [],
): BranchSelection | null {
  const allowed = allowedBranches(facts);
  const isMultiBranch = (facts.branchCount ?? facts.activeBranchIds.length) > 1;
  const only = allowed.length === 1 ? allowed[0]! : undefined;

  if (header === undefined || header === ALL_BRANCHES) {
    return { allowed, selected: only ?? ALL_BRANCHES, isMultiBranch };
  }
  const named = header.toLowerCase();
  if (readableSuspendedIds.includes(named)) return { allowed: [], selected: named, isMultiBranch, readOnly: true };
  if (!allowed.includes(named)) return null;
  return { allowed, selected: named, isMultiBranch };
}
