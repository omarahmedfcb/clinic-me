// Where each tooth sits as the dentist faces the patient (patient's right on the viewer's left). Each arch is a U open at the back:
// a front arc through the canines, then near-vertical legs to the molars; crowns in mm, nearly touching, scaled to fill 80% of the width.
import { type Dentition, isUpper, teethOf } from "./odontogram-model.ts";

export type ToothType = "INCISOR" | "CANINE" | "PREMOLAR" | "MOLAR";
export type Vec = [number, number];
export interface PlacedTooth {
  tooth: string; type: ToothType; upper: boolean; primary: boolean; centre: Vec; distal: Vec; buccal: Vec; width: number; depth: number; label: Vec;
}

const DEPTH_RATIO = 0.7;
const GAP = 0.5;
const ARCH_GAP = 12;
const MIXED_PRIMARY = 0.7;
const MARGIN = 34;
export const CHART_WIDTH = 600;
export const MIDLINE = CHART_WIDTH / 2;
export const FILL_SHARE = 0.8;

const SIZES: Record<"permanentUpper" | "permanentLower" | "primaryUpper" | "primaryLower", Vec[]> = {
  permanentUpper: [[8.5, 7], [6.5, 6], [7.5, 8], [7, 9], [6.5, 9], [10, 11], [9, 11], [8.5, 10]],
  permanentLower: [[5, 6], [5.5, 6], [7, 7.5], [7, 7.5], [7, 8], [11, 10.5], [10.5, 10], [10, 9.5]],
  primaryUpper: [[6.5, 5], [5.2, 4.5], [7, 6.5], [7, 8.5], [8.8, 10]],
  primaryLower: [[4.2, 4], [4.1, 4], [5, 5], [7.7, 7], [9.9, 8.7]],
};

const isPrimary = (tooth: string) => Number(tooth[0]) >= 5;
const position = (tooth: string) => Number(tooth[1]);
const onViewerLeft = (tooth: string) => [1, 4, 5, 8].includes(Number(tooth[0]));

export function toothType(tooth: string): ToothType {
  const p = position(tooth);
  if (p <= 2) return "INCISOR";
  if (p === 3) return "CANINE";
  return isPrimary(tooth) || p >= 6 ? "MOLAR" : "PREMOLAR";
}

function sizeOf(tooth: string): Vec {
  const table = SIZES[`${isPrimary(tooth) ? "primary" : "permanent"}${isUpper(tooth) ? "Upper" : "Lower"}`];
  return table[position(tooth) - 1] as Vec;
}

interface MmTooth { tooth: string; centre: Vec; distal: Vec; buccal: Vec; width: number; depth: number }

const STEPS = 2000;
const UNIT_ARC = (() => {
  const rows = [{ theta: 0, s: 0 }];
  for (let i = 1; i <= STEPS; i += 1) {
    const [a, b] = [((i - 1) / STEPS) * (Math.PI / 2), (i / STEPS) * (Math.PI / 2)];
    const step = Math.hypot(Math.sin(b) - Math.sin(a), DEPTH_RATIO * (Math.cos(a) - Math.cos(b)));
    rows.push({ theta: b, s: (rows[i - 1] as { s: number }).s + step });
  }
  return rows;
})();

function arch(widths: number[]) {
  let along = 0;
  const centres = widths.map((w) => { const s = along + GAP / 2 + w / 2; along += w + GAP; return s; });
  const halfWidth = along / (UNIT_ARC[STEPS] as { s: number }).s;
  const at = (s: number) => {
    const row = UNIT_ARC.find((r) => r.s * halfWidth >= s) ?? (UNIT_ARC[STEPS] as { theta: number });
    const [tx, tb] = [halfWidth * Math.cos(row.theta), DEPTH_RATIO * halfWidth * Math.sin(row.theta)];
    const length = Math.hypot(tx, tb);
    return { x: halfWidth * Math.sin(row.theta), back: DEPTH_RATIO * halfWidth * (1 - Math.cos(row.theta)), tx: tx / length, tb: tb / length };
  };
  return { at, centres, depth: DEPTH_RATIO * halfWidth };
}

const mirrored = (t: MmTooth): MmTooth => (onViewerLeft(t.tooth)
  ? { ...t, centre: [-t.centre[0], t.centre[1]], distal: [-t.distal[0], t.distal[1]], buccal: [-t.buccal[0], t.buccal[1]] } : t);
const quadrantTeeth = (dentition: Dentition, q: number) => teethOf(dentition).filter((tooth) => Number(tooth[0]) === q).sort();

function outerArches(dentition: Dentition): MmTooth[] {
  return (dentition === "PRIMARY" ? [5, 6, 7, 8] : [1, 2, 3, 4]).flatMap((q) => {
    const teeth = quadrantTeeth(dentition, q);
    const upper = isUpper(teeth[0] as string);
    const a = arch(teeth.map((tooth) => sizeOf(tooth)[0]));
    const sign = upper ? 1 : -1;
    const front = -sign * (a.depth + ARCH_GAP / 2);
    return teeth.map((tooth, i) => {
      const p = a.at(a.centres[i] as number);
      const [width, depth] = sizeOf(tooth);
      return mirrored({ tooth, centre: [p.x, front + sign * p.back], distal: [p.tx, sign * p.tb], buccal: [p.tb, -sign * p.tx], width, depth });
    });
  });
}

const extent = (t: MmTooth, axis: 0 | 1) => (Math.abs(t.distal[axis]) * t.width + Math.abs(t.buccal[axis]) * t.depth) / 2;
const PERMANENT_MM = outerArches("PERMANENT");
const SCALE = (FILL_SHARE * CHART_WIDTH) / (2 * Math.max(...PERMANENT_MM.map((t) => Math.abs(t.centre[0]) + extent(t, 0))));
const TOP = Math.min(...PERMANENT_MM.map((t) => t.centre[1] - extent(t, 1)));
const BOTTOM = Math.max(...PERMANENT_MM.map((t) => t.centre[1] + extent(t, 1)));
export const OCCLUSAL_Y = MARGIN - TOP * SCALE;
export const CHART_HEIGHT = (BOTTOM - TOP) * SCALE + 2 * MARGIN;

function mixedPrimaries(permanent: MmTooth[]): MmTooth[] {
  const room = 20 / SCALE;
  return [5, 6, 7, 8].flatMap((q) => {
    let previous: MmTooth | null = null;
    return quadrantTeeth("PRIMARY", q).map((tooth) => {
      const successor = permanent.find((t) => t.tooth === `${q - 4}${tooth[1]}`) as MmTooth;
      const [width, depth] = sizeOf(tooth).map((mm) => mm * MIXED_PRIMARY) as Vec;
      const inset = successor.depth / 2 + depth / 2 + room;
      let centre: Vec = [successor.centre[0] - successor.buccal[0] * inset, successor.centre[1] - successor.buccal[1] * inset];
      const before: MmTooth | null = previous;
      const clearance = before === null
        ? Math.abs(centre[0]) - (width + GAP * MIXED_PRIMARY) / 2
        : Math.hypot(centre[0] - before.centre[0], centre[1] - before.centre[1]) - (width + before.width) / 2 - GAP * MIXED_PRIMARY;
      if (clearance < 0) centre = [centre[0] - successor.distal[0] * clearance, centre[1] - successor.distal[1] * clearance];
      previous = { tooth, centre, distal: successor.distal, buccal: successor.buccal, width, depth };
      return previous;
    });
  });
}

function toUnits(t: MmTooth): PlacedTooth {
  const centre: Vec = [MIDLINE + t.centre[0] * SCALE, OCCLUSAL_Y + t.centre[1] * SCALE];
  const [width, depth] = [t.width * SCALE, t.depth * SCALE];
  const offset = depth / 2 + (isPrimary(t.tooth) ? 5 : 6) + 4 * Math.abs(t.buccal[0]);
  return {
    tooth: t.tooth, type: toothType(t.tooth), upper: isUpper(t.tooth), primary: isPrimary(t.tooth), centre, distal: t.distal, buccal: t.buccal,
    width, depth, label: [centre[0] + t.buccal[0] * offset, centre[1] + t.buccal[1] * offset],
  };
}

export function frameFor(dentition: Dentition): { top: number; height: number } {
  const ys = layoutFor(dentition).flatMap((t) => [t.centre[1] - Math.max(t.width, t.depth) / 2, t.centre[1] + Math.max(t.width, t.depth) / 2, t.label[1]]);
  const top = Math.max(0, Math.min(...ys) - MARGIN);
  return { top, height: Math.min(CHART_HEIGHT, Math.max(...ys) + MARGIN) - top };
}

const LAYOUTS = new Map<Dentition, PlacedTooth[]>();
export function layoutFor(dentition: Dentition): PlacedTooth[] {
  const cached = LAYOUTS.get(dentition)
    ?? (dentition === "MIXED" ? [...PERMANENT_MM, ...mixedPrimaries(PERMANENT_MM)] : outerArches(dentition)).map(toUnits);
  LAYOUTS.set(dentition, cached);
  return cached;
}
