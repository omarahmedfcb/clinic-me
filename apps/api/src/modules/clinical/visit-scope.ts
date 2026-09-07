// A draft is private to its author; a completed visit is visible to any reader already past access.
// Every read of `visits` spreads this — visit-readers-are-scoped.spec.ts fails the build if one does not.

export interface VisitScopeCaller {
  actor: { userId: string };
}

export function visitScope(caller: VisitScopeCaller) {
  return {
    OR: [
      { status: "COMPLETED" as const },
      { status: "DRAFT" as const, createdBy: caller.actor.userId },
    ],
  };
}
