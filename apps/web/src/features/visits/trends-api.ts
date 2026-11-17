// CHARTS-DESIGN §6 (T): mirrors apps/api/src/modules/clinical/trend-series.ts. A refusal or a failed read is `null`, never no series:
// "could not load" and "nothing recorded" are different sentences.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface TrendPoint { visitId: string; appointmentId: string; at: string; value: number }
export interface TrendSeries {
  id: string;
  source: "VITALS" | "RECORD" | "SECTION";
  code: string | null;
  key: string;
  unit: string | null;
  label: string | null;
  points: TrendPoint[];
}

export const RECENT_POINTS = 12;

export async function loadTrends(authFetch: AuthFetch, appointmentId: string): Promise<TrendSeries[] | null> {
  try {
    const response = await authFetch(`/api/appointments/${appointmentId}/trends`);
    if (!response.ok) return null;
    const body = (await response.json()) as { series?: unknown };
    return Array.isArray(body.series) ? (body.series as TrendSeries[]) : null;
  } catch {
    return null;
  }
}

export const windowed = (points: readonly TrendPoint[], all: boolean): TrendPoint[] => (all ? [...points] : points.slice(-RECENT_POINTS));
