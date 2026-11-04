// Step 8 (BRANCHES-DESIGN §9 A): the clinic admin's branches, the operator's limit, its grace and the request to raise it.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface AdminBranch {
  id: string;
  name: string;
  nameEn: string | null;
  address: string;
  addressEn: string | null;
  phone: string;
  secondaryPhone: string | null;
  printedWorkingHours: string | null;
  receiptPrefix: string | null;
  invoicePrefix: string | null;
  isDefault: boolean;
  status: "ACTIVE" | "SUSPENDED";
  suspendedAt: string | null;
  /** True once a receipt or invoice has been numbered with the prefix: it can no longer change (§3). */
  prefixesFixed: boolean;
  /** Step 6.6: future-dated exceptions put to the admin when this branch was created, not yet answered. */
  pendingReviews: number;
}

export interface ReviewItem {
  id: string;
  decision: "KEEP" | "COPY_TO_NEW_BRANCH" | null;
  exception: {
    id: string; date: string; type: string; scope: "ONE_BRANCH" | "EVERY_BRANCH"; branchName: string | null; doctorName: string | null;
    startTime: string | null; endTime: string | null; reason: string | null;
  };
}

export interface LimitStatus {
  maxBranches: number;
  activeBranches: number;
  excess: number;
  grace: { id: string; status: string; endsAt: string; deferredReason: string | null; chosen: string[] } | null;
  branches: { id: string; name: string; isDefault: boolean; futureBookings: number }[];
}

export interface BranchRequest {
  id: string;
  requestedLimit: number;
  status: string;
}

export interface BranchDraft {
  name: string;
  address: string;
  phone: string;
  secondaryPhone: string;
  printedWorkingHours: string;
  prefix: string;
}

export type Refusal = { code: string; params: Record<string, unknown> };
export type Outcome<T> = { ok: true; value: T } | { ok: false; refusal: Refusal };

async function outcome<T>(response: Response): Promise<Outcome<T>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, value: body as T };
  return { ok: false, refusal: { code: typeof body["code"] === "string" ? body["code"] : "INTERNAL", params: (body["params"] as Record<string, unknown>) ?? {} } };
}

const JSON_HEADERS = { "content-type": "application/json" };

// The three reads degrade to "nothing to show" on any unexpected answer, so one failing call never takes the settings page down.
export async function loadBranches(authFetch: AuthFetch): Promise<AdminBranch[]> {
  const response = await authFetch("/api/branches");
  const body = response.ok ? ((await response.json().catch(() => null)) as { branches?: unknown } | null) : null;
  return Array.isArray(body?.branches) ? (body.branches as AdminBranch[]) : [];
}

export async function loadLimit(authFetch: AuthFetch): Promise<LimitStatus | null> {
  const response = await authFetch("/api/branch-limit");
  const body = response.ok ? ((await response.json().catch(() => null)) as Partial<LimitStatus> | null) : null;
  return typeof body?.maxBranches === "number" && Array.isArray(body.branches) ? (body as LimitStatus) : null;
}

export async function loadRequests(authFetch: AuthFetch): Promise<BranchRequest[]> {
  const response = await authFetch("/api/branch-requests");
  const body = response.ok ? ((await response.json().catch(() => null)) as { requests?: unknown } | null) : null;
  return Array.isArray(body?.requests) ? (body.requests as BranchRequest[]) : [];
}

/** One prefix for both receipts and invoices, as the admin sees it. Optional fields left empty are not sent. */
const fieldsOf = (draft: BranchDraft) => ({
  name: draft.name,
  address: draft.address,
  phone: draft.phone,
  secondaryPhone: draft.secondaryPhone.trim() === "" ? null : draft.secondaryPhone,
  printedWorkingHours: draft.printedWorkingHours.trim() === "" ? null : draft.printedWorkingHours,
});

export async function createBranch(authFetch: AuthFetch, draft: BranchDraft) {
  const body = JSON.stringify({ ...fieldsOf(draft), receiptPrefix: draft.prefix, invoicePrefix: draft.prefix });
  return outcome<{ id: string; reviewCount: number; activeBranches: number }>(await authFetch("/api/branches", { method: "POST", headers: JSON_HEADERS, body }));
}

export async function updateBranch(authFetch: AuthFetch, id: string, draft: BranchDraft, prefixFixed: boolean) {
  const prefix = prefixFixed || draft.prefix.trim() === "" ? {} : { receiptPrefix: draft.prefix, invoicePrefix: draft.prefix };
  const body = JSON.stringify({ ...fieldsOf(draft), ...prefix });
  return outcome<{ id: string }>(await authFetch(`/api/branches/${id}`, { method: "PATCH", headers: JSON_HEADERS, body }));
}

export async function suspendBranch(authFetch: AuthFetch, id: string, reason: string) {
  return outcome<{ id: string }>(await authFetch(`/api/branches/${id}/suspend`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ reason }) }));
}

export async function requestHigherLimit(authFetch: AuthFetch, requestedLimit: number) {
  return outcome<BranchRequest>(await authFetch("/api/branch-requests", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ requestedLimit }) }));
}

/** Null on a failed read: "nothing to review" is a claim a failed request must not make. */
export async function loadExceptionReview(authFetch: AuthFetch, branchId: string): Promise<ReviewItem[] | null> {
  const response = await authFetch(`/api/branches/${branchId}/exception-review`);
  const body = response.ok ? ((await response.json().catch(() => null)) as { items?: unknown } | null) : null;
  return Array.isArray(body?.items) ? (body.items as ReviewItem[]) : null;
}

export async function decideExceptionReview(authFetch: AuthFetch, branchId: string, reviewId: string, decision: "KEEP" | "COPY_TO_NEW_BRANCH") {
  return outcome<{ decision: string }>(await authFetch(`/api/branches/${branchId}/exception-review/${reviewId}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ decision }) }));
}

export async function chooseToSuspend(authFetch: AuthFetch, branchIds: string[]) {
  return outcome<unknown>(await authFetch("/api/branch-limit/choice", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ branchIds }) }));
}
