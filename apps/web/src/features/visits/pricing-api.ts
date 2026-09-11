// What the visit costs, and the doctor's signed adjustment to it — R1. Money is minor units.

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface VisitPricing {
  subtotalMinor: number;
  /** Signed. Negative lowers the total. Null when nothing has been adjusted. */
  adjustmentMinor: number | null;
  adjustmentReason: string | null;
  adjustedAt: string | null;
  totalMinor: number;
  /** False hides the control entirely; the route refuses regardless. */
  mayAdjust: boolean;
}

export const NO_PRICING: VisitPricing = {
  subtotalMinor: 0,
  adjustmentMinor: null,
  adjustmentReason: null,
  adjustedAt: null,
  totalMinor: 0,
  mayAdjust: false,
};

// The paths are written out at both call sites rather than built by a helper, so the
// route-capability manifest can read them.

export async function loadVisitPricing(
  authFetch: AuthFetch,
  appointmentId: string,
  visitId: string,
): Promise<VisitPricing> {
  const response = await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/pricing`);
  if (!response.ok) return NO_PRICING;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null ? { ...NO_PRICING, ...body } : NO_PRICING;
}

export async function saveVisitAdjustment(
  authFetch: AuthFetch,
  appointmentId: string,
  visitId: string,
  input: { adjustmentMinor: number | null; reason: string | null },
): Promise<VisitPricing | null> {
  const response = await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/pricing`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.ok ? ((await response.json()) as VisitPricing) : null;
}
