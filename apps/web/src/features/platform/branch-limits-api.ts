// Step 9 A: the console's side of branch limits — the raise-limit queue, unresolved graces, one clinic's limit and history.
import { post, send, type Refused } from "./platform-api.ts";

export interface QueuedRequest {
  id: string;
  tenantId: string;
  clinicName: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  requestedLimit: number;
  currentLimit: number;
  activeBranches: number;
  note: string | null;
  requestedByName: string;
  createdAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
}

export interface Grace {
  id: string;
  tenantId: string;
  clinicName: string;
  status: "OPEN" | "DEFERRED";
  currentLimit: number;
  activeBranches: number;
  startedAt: string;
  endsAt: string;
  deferredAt: string | null;
  deferredReason: string | null;
}

export interface BranchLimitView {
  maxBranches: number;
  activeBranches: number;
  grace: Grace | null;
  branches: { id: string; name: string; status: "ACTIVE" | "SUSPENDED"; isDefault: boolean; chosen: boolean }[];
  history: { id: string; previousLimit: number; newLimit: number; reason: string; changedByName: string; changedAt: string }[];
}

/** Each read throws on a failed answer: an empty queue is a claim, and a failed read must not make it. */
async function read<T>(path: string, pick: (body: Record<string, unknown>) => T | undefined): Promise<T> {
  const response = await send(path);
  if (!response.ok) throw new Error(`GET ${path} -> ${response.status}`);
  const value = pick((await response.json()) as Record<string, unknown>);
  if (value === undefined) throw new Error(`GET ${path} -> unreadable payload`);
  return value;
}

export const loadRequestQueue = (): Promise<QueuedRequest[]> =>
  read("/platform/branch-requests", (body) => (Array.isArray(body["requests"]) ? (body["requests"] as QueuedRequest[]) : undefined));

export const loadGraces = (): Promise<Grace[]> =>
  read("/platform/branch-limit-graces", (body) => (Array.isArray(body["graces"]) ? (body["graces"] as Grace[]) : undefined));

export const loadBranchLimit = (tenantId: string): Promise<BranchLimitView> =>
  read(`/platform/clinics/${tenantId}/branch-limit`, (body) =>
    typeof body["maxBranches"] === "number" && Array.isArray(body["history"]) ? (body as unknown as BranchLimitView) : undefined);

export const decideRequest = (requestId: string, input: { approve: boolean; reason?: string }): Promise<{ ok: true } | Refused> =>
  post(`/platform/branch-requests/${requestId}/decision`, input);

export const setBranchLimit = (tenantId: string, input: { maxBranches: number; reason: string }): Promise<{ ok: true } | Refused> =>
  post(`/platform/clinics/${tenantId}/branch-limit`, input);
