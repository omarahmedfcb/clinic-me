// CHARTS-DESIGN §4.6 (D2): the dental plan's client, mirroring apps/api/src/modules/clinical/dental-plan.ts. Each write answers
// with the whole plan; "done" and "undo" change the visit's procedure lines, so they announce it for the procedures and total.
import { useEffect, useState } from "react";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type PlanStatus = "PLANNED" | "DONE" | "CANCELLED";
export interface PlanItem {
  id: string;
  tooth: string;
  surfaces: string[];
  serviceId: string;
  serviceNameAr: string;
  serviceNameEn: string;
  priceMinor: number;
  currency: string;
  status: PlanStatus;
  plannedVisitId: string;
  doneVisitId: string | null;
  createdAt: string;
  events: { eventType: string; toStatus: PlanStatus; priceMinorAfter: number; reason: string | null; visitId: string; createdAt: string }[];
}
export type PlanResult = { ok: true; items: PlanItem[] } | { ok: false; code: string; params: Record<string, unknown> };

export const PROCEDURES_CHANGED_EVENT = "clinic-os:procedures-changed";

async function answer(response: Response): Promise<PlanResult> {
  const body = (await response.json().catch(() => null)) as unknown;
  if (response.ok && Array.isArray(body)) return { ok: true, items: body as PlanItem[] };
  const refused = body as { code?: string; params?: Record<string, unknown> } | null;
  return { ok: false, code: refused?.code ?? "INTERNAL", params: refused?.params ?? {} };
}

export async function loadPlan(authFetch: AuthFetch, appointmentId: string, visitId: string): Promise<PlanItem[]> {
  const result = await answer(await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/dental-plan`));
  return result.ok ? result.items : [];
}

export type PlanChange =
  | { kind: "plan"; tooth: string; surfaces: string[]; serviceId: string }
  | { kind: "done"; itemId: string }
  | { kind: "cancel" | "revert"; itemId: string; reason: string }
  | { kind: "reprice"; itemId: string; priceMinor: number; reason: string };

const posting = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function send(authFetch: AuthFetch, appointmentId: string, visitId: string, change: PlanChange): Promise<Response> {
  if (change.kind === "plan") {
    return authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/dental-plan/items`, { method: "POST", ...posting({ tooth: change.tooth, surfaces: change.surfaces, serviceId: change.serviceId }) });
  }
  if (change.kind === "done") return authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/dental-plan/items/${change.itemId}/done`, { method: "POST", ...posting({}) });
  if (change.kind === "reprice") return authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/dental-plan/items/${change.itemId}/reprice`, { method: "POST", ...posting({ priceMinor: change.priceMinor, reason: change.reason }) });
  if (change.kind === "cancel") return authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/dental-plan/items/${change.itemId}/cancel`, { method: "POST", ...posting({ reason: change.reason }) });
  return authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/dental-plan/items/${change.itemId}/revert`, { method: "POST", ...posting({ reason: change.reason }) });
}

export async function changePlan(authFetch: AuthFetch, appointmentId: string, visitId: string, change: PlanChange): Promise<PlanResult> {
  const result = await answer(await send(authFetch, appointmentId, visitId, change));
  if (result.ok && (change.kind === "done" || change.kind === "revert")) window.dispatchEvent(new CustomEvent(PROCEDURES_CHANGED_EVENT));
  return result;
}

export function useProceduresChanged(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = (): void => setVersion((n) => n + 1);
    window.addEventListener(PROCEDURES_CHANGED_EVENT, bump);
    return () => window.removeEventListener(PROCEDURES_CHANGED_EVENT, bump);
  }, []);
  return version;
}

export const openItems = (items: PlanItem[]): PlanItem[] =>
  items.filter((item) => item.status === "PLANNED").sort((a, b) => Number(a.tooth) - Number(b.tooth) || a.createdAt.localeCompare(b.createdAt));
