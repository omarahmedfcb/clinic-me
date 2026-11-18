// CHARTS-DESIGN §17: the sheets that can be sent, the Arabic title the message names, and the emptiness that prints nothing, so it sends
// nothing either. Pure: the web's print buttons are disabled by the same rules.
export const SHEET_KINDS = ["VACCINATIONS", "TREATMENT_PLAN", "ANTENATAL", "SPECTACLES"] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];

export const isSheetKind = (value: string): value is SheetKind => (SHEET_KINDS as readonly string[]).includes(value);

export const SHEET_TITLE_AR: Record<SheetKind, string> = {
  VACCINATIONS: "سجل التطعيمات",
  TREATMENT_PLAN: "خطة العلاج",
  ANTENATAL: "كارت متابعة الحمل",
  SPECTACLES: "وصفة النظارة",
};

import { hasRx, type EyeRx } from "../ophthalmology/eye-exam.ts";

export type SheetRecord =
  | { kind: "VACCINATIONS"; rows: readonly { current: unknown }[] }
  | { kind: "TREATMENT_PLAN"; items: readonly { status: string }[] }
  | { kind: "ANTENATAL"; episodes: readonly unknown[] }
  | { kind: "SPECTACLES"; rows: readonly { current: { od: EyeRx; os: EyeRx } }[] };

export function isEmptySheet(record: SheetRecord): boolean {
  switch (record.kind) {
    case "VACCINATIONS": return record.rows.every((row) => row.current === null);
    case "TREATMENT_PLAN": return !record.items.some((item) => item.status === "PLANNED");
    case "ANTENATAL": return record.episodes.length === 0;
    case "SPECTACLES": return !record.rows.some((row) => hasRx(row.current.od) || hasRx(row.current.os));
  }
}
