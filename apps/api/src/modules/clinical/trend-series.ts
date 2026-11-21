// CHARTS-DESIGN §6 (T): a patient's numbers over their completed visits. Pure, so the series rules are tested without a database:
// a section field is one series per (code, key, unit), so a unit change starts a new one, and a vital is never merged with a field.

export const TREND_VITALS = [
  { key: "systolic", unit: "mmHg" },
  { key: "diastolic", unit: "mmHg" },
  { key: "pulseBpm", unit: "bpm" },
  { key: "temperatureC", unit: "°C" },
  { key: "weightKg", unit: "kg" },
] as const;

/** Every specialty-record series key; the web labels each as records.series.<key>, and web-trend-labels.spec reads this list (2026-11-21). */
export const TREND_RECORD_KEYS = ["fundalHeightCm", "fetalHeartBpm", "iopRight", "iopLeft", "waistCm", "bodyFatPct", "bmi", "ptaRight", "ptaLeft"] as const;
export type TrendRecordKey = (typeof TREND_RECORD_KEYS)[number];

export interface TrendField { key: string; label: string; type: string; unit?: string; hidden?: boolean }

export interface TrendVisit {
  visitId: string;
  appointmentId: string;
  at: string;
  vitals: unknown;
  /** A specialty record's numbers at this visit (CHARTS-DESIGN §11.0), one series per kind and key, never merged with a field. */
  records?: Array<{ kind: string; key: TrendRecordKey; unit: string; value: number }>;
  sections: Array<{ code: string; fields: TrendField[]; values: Record<string, unknown> }>;
}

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

const asNumber = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function buildTrendSeries(visits: readonly TrendVisit[]): TrendSeries[] {
  const ordered = [...visits].sort((a, b) => a.at.localeCompare(b.at) || a.visitId.localeCompare(b.visitId));
  const series = new Map<string, TrendSeries>();
  const add = (id: string, make: () => Omit<TrendSeries, "points">, point: TrendPoint, label?: string) => {
    const found = series.get(id) ?? { ...make(), points: [] };
    found.points.push(point);
    if (label !== undefined) found.label = label;
    series.set(id, found);
  };

  for (const visit of ordered) {
    const base = { visitId: visit.visitId, appointmentId: visit.appointmentId, at: visit.at };
    const vitals = typeof visit.vitals === "object" && visit.vitals !== null ? (visit.vitals as Record<string, unknown>) : {};
    for (const vital of TREND_VITALS) {
      const value = asNumber(vitals[vital.key]);
      if (value === null) continue;
      add(`vitals:${vital.key}`, () => ({ id: `vitals:${vital.key}`, source: "VITALS", code: null, key: vital.key, unit: vital.unit, label: null }), { ...base, value });
    }
    for (const record of visit.records ?? []) {
      const id = `record:${record.kind}:${record.key}`;
      add(id, () => ({ id, source: "RECORD", code: record.kind, key: record.key, unit: record.unit, label: null }), { ...base, value: record.value });
    }
    for (const section of visit.sections) {
      for (const field of section.fields) {
        if (field.type !== "number" || field.hidden === true) continue;
        const value = asNumber(section.values[field.key]);
        if (value === null) continue;
        const unit = field.unit?.trim() || null;
        const id = `section:${section.code}:${field.key}:${unit ?? ""}`;
        add(id, () => ({ id, source: "SECTION", code: section.code, key: field.key, unit, label: field.label }), { ...base, value }, field.label);
      }
    }
  }

  const vitalOrder = (id: string) => TREND_VITALS.findIndex((vital) => `vitals:${vital.key}` === id);
  const sourceOrder = { VITALS: 0, RECORD: 1, SECTION: 2 } as const;
  return [...series.values()].sort((a, b) =>
    a.source !== b.source ? sourceOrder[a.source] - sourceOrder[b.source]
      : a.source === "VITALS" ? vitalOrder(a.id) - vitalOrder(b.id)
        : a.id.localeCompare(b.id));
}
