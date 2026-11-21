// CHARTS-DESIGN §17: the sheets that can be sent, the Arabic title the message names, and the emptiness that prints nothing, so it sends
// nothing either. Pure: the web's print buttons are disabled by the same rules.
export const SHEET_KINDS = ["VACCINATIONS", "TREATMENT_PLAN", "ANTENATAL", "SPECTACLES", "DIET_PLAN", "HEARING"] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];

export const isSheetKind = (value: string): value is SheetKind => (SHEET_KINDS as readonly string[]).includes(value);

export const SHEET_TITLE_AR: Record<SheetKind, string> = {
  VACCINATIONS: "سجل التطعيمات",
  TREATMENT_PLAN: "خطة العلاج",
  ANTENATAL: "كارت متابعة الحمل",
  SPECTACLES: "وصفة النظارة",
  DIET_PLAN: "خطة الدايت",
  HEARING: "تقرير السمع",
};

import { hasRx, type EyeRx } from "../ophthalmology/eye-exam.ts";
import { isEmptyAudiogram, type Audiogram } from "../ent/hearing.ts";

export type SheetRecord =
  | { kind: "VACCINATIONS"; rows: readonly { current: unknown }[] }
  | { kind: "TREATMENT_PLAN"; items: readonly { status: string }[] }
  | { kind: "ANTENATAL"; episodes: readonly unknown[] }
  | { kind: "SPECTACLES"; rows: readonly { current: { od: EyeRx; os: EyeRx } }[] }
  | { kind: "DIET_PLAN"; plan: { meals: Record<string, readonly unknown[]>; fluids: string; avoid: string } | null }
  | { kind: "HEARING"; audiogram: Audiogram | null };

export function isEmptySheet(record: SheetRecord): boolean {
  switch (record.kind) {
    case "VACCINATIONS": return record.rows.every((row) => row.current === null);
    case "TREATMENT_PLAN": return !record.items.some((item) => item.status === "PLANNED");
    case "ANTENATAL": return record.episodes.length === 0;
    case "SPECTACLES": return !record.rows.some((row) => hasRx(row.current.od) || hasRx(row.current.os));
    case "HEARING": return record.audiogram === null || isEmptyAudiogram(record.audiogram);
    case "DIET_PLAN": return record.plan === null
      || (Object.values(record.plan.meals).every((lines) => lines.length === 0) && record.plan.fluids.trim() === "" && record.plan.avoid.trim() === "");
  }
}
