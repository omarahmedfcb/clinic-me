// CHARTS-DESIGN §12.1: the eye record's rules, pure. Acuity is a choice on the 6 m Snellen scale (ICO; the line set is convention, Q10/Q17);
// a prescription is in 0.25 D steps with its axis exactly when the cylinder is not zero; PD is binocular, as Egyptian opticians write it.
export const VISUAL_ACUITY = [
  "6/4", "6/5", "6/6", "6/7.5", "6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "5/60", "4/60", "3/60", "2/60", "1/60", "CF", "HM", "PL", "NPL",
] as const;
export type VisualAcuity = (typeof VISUAL_ACUITY)[number];

export interface EyeRx { iop: number | null; sphere: number | null; cylinder: number | null; axis: number | null; add: number | null }
export type RangeField = "iop" | "sphere" | "cylinder" | "axis" | "add" | "pd" | "nearPd";

/** The accepted ranges; the refusal's words (`range.*` in strings.ts) are held to them by eye-range-messages.spec.ts. */
export const RANGES: Record<RangeField, { min: number; max: number; step: number }> = {
  iop: { min: 0, max: 80, step: 0.5 },
  sphere: { min: -30, max: 30, step: 0.25 },
  cylinder: { min: -10, max: 10, step: 0.25 },
  axis: { min: 1, max: 180, step: 1 },
  add: { min: 0.25, max: 4, step: 0.25 },
  pd: { min: 40, max: 80, step: 0.5 },
  nearPd: { min: 40, max: 80, step: 0.5 },
};

const fits = (field: RangeField, value: number | null) => {
  if (value === null) return true;
  const { min, max, step } = RANGES[field];
  return value >= min && value <= max && Math.abs(value / step - Math.round(value / step)) < 1e-9;
};

/** The first field of one eye that breaks the rules, or null. An all-empty eye is valid: nothing was measured. */
export function eyeProblems(eye: EyeRx): RangeField[] {
  const cylindrical = eye.cylinder !== null && eye.cylinder !== 0;
  return [
    ...(["iop", "sphere", "cylinder"] as const).filter((field) => !fits(field, eye[field])),
    ...(cylindrical !== (eye.axis !== null) || !fits("axis", eye.axis) ? ["axis" as const] : []),
    ...(fits("add", eye.add) ? [] : ["add" as const]),
  ];
}

/** PD is one binocular distance for both eyes, with an optional near PD (2026-11-18). */
export function pdProblems(pd: number | null, nearPd: number | null): RangeField[] {
  return [...(fits("pd", pd) ? [] : ["pd" as const]), ...(fits("nearPd", nearPd) ? [] : ["nearPd" as const])];
}

export const hasRx = (eye: EyeRx) => eye.sphere !== null || eye.cylinder !== null || eye.add !== null;
