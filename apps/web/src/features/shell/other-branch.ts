// BRANCHES-DESIGN §5 (ruled 2026-10-29): a record the API found in another branch the caller may select. Only the 404 that says
// RECORD_IN_OTHER_BRANCH becomes this; every other failure, the plain 404 included, is left as it was.
export class InOtherBranch extends Error {
  constructor(readonly branchId: string) {
    super("record in another branch");
  }
}

export async function throwIfOtherBranch(response: Response): Promise<void> {
  if (response.status !== 404) return;
  const body = (await response.clone().json().catch(() => null)) as { code?: unknown; params?: { branchId?: unknown } } | null;
  if (body?.code === "RECORD_IN_OTHER_BRANCH" && typeof body.params?.branchId === "string") throw new InOtherBranch(body.params.branchId);
}
