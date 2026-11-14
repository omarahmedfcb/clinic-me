// The arch layout's promises (#286 reviews, 2026-11-13): every tooth once, the dentist's view, a U open at the back filling 80%
// of the width, neighbours nearly touching, numbers buccal and clear of every crown, primaries at 70% inside their successors.
import { describe, expect, test } from "vitest";
import { teethOf, type Dentition } from "./odontogram-model.ts";
import { CHART_WIDTH, MIDLINE, OCCLUSAL_Y, frameFor, layoutFor, toothType, type PlacedTooth } from "./odontogram-layout.ts";

const DENTITIONS: Dentition[] = ["PERMANENT", "PRIMARY", "MIXED"];
const byTooth = (dentition: Dentition) => new Map(layoutFor(dentition).map((placed) => [placed.tooth, placed]));
const distance = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dot = (a: [number, number], b: [number, number]) => a[0] * b[0] + a[1] * b[1];
const relative = (point: [number, number], t: PlacedTooth): [number, number] => [point[0] - t.centre[0], point[1] - t.centre[1]];
const insideCrown = (point: [number, number], t: PlacedTooth) => {
  const r = relative(point, t);
  return (dot(r, t.distal) / (t.width / 2)) ** 2 + (dot(r, t.buccal) / (t.depth / 2)) ** 2 <= 1;
};

describe("the odontogram's arches", () => {
  test.each(DENTITIONS)("%s: every tooth of the dentition is drawn exactly once", (dentition) => {
    expect(layoutFor(dentition).map((placed) => placed.tooth).sort()).toEqual([...teethOf(dentition)].sort());
  });

  test.each(DENTITIONS)("%s: the patient's right is on the viewer's left, and the upper arch is above the occlusal line", (dentition) => {
    for (const placed of layoutFor(dentition)) {
      const quadrant = Number(placed.tooth[0]);
      expect(placed.centre[0] < MIDLINE).toBe([1, 4, 5, 8].includes(quadrant));
      expect(placed.centre[1] < OCCLUSAL_Y).toBe([1, 2, 5, 6].includes(quadrant));
    }
  });

  test.each(DENTITIONS)("%s: no two teeth overlap", (dentition) => {
    const placed = layoutFor(dentition);
    const clashes = placed.flatMap((a, i) => placed.slice(i + 1)
      .filter((b) => distance(a.centre, b.centre) < (Math.min(a.width, a.depth) + Math.min(b.width, b.depth)) / 2)
      .map((b) => `${a.tooth}/${b.tooth}`));
    expect(clashes).toEqual([]);
  });

  test.each(DENTITIONS)("%s: each number is inside the frame, on its tooth's buccal side, clear of every crown and of other numbers", (dentition) => {
    const placed = layoutFor(dentition);
    const frame = frameFor(dentition);
    for (const t of placed) {
      expect(t.label[0]).toBeGreaterThan(0);
      expect(t.label[0]).toBeLessThan(CHART_WIDTH);
      expect(t.label[1]).toBeGreaterThan(frame.top);
      expect(t.label[1]).toBeLessThan(frame.top + frame.height);
      expect(dot(relative(t.label, t), t.buccal)).toBeGreaterThan(t.depth / 2);
      expect(placed.filter((other) => insideCrown(t.label, other)).map((other) => other.tooth)).toEqual([]);
      expect(placed.filter((other) => other !== t && distance(other.label, t.label) < 12).map((other) => other.tooth)).toEqual([]);
    }
  });

  test("permanent: the crowns fill about 80% of the chart's width", () => {
    const xs = layoutFor("PERMANENT").flatMap((t) => [t.centre[0] - t.width / 2, t.centre[0] + t.width / 2]);
    expect((Math.max(...xs) - Math.min(...xs)) / CHART_WIDTH).toBeCloseTo(0.8, 1);
  });

  test("permanent: neighbours in a quadrant nearly touch", () => {
    const permanent = byTooth("PERMANENT");
    for (const q of [1, 2, 3, 4]) {
      for (let p = 1; p < 8; p += 1) {
        const [a, b] = [permanent.get(`${q}${p}`)!, permanent.get(`${q}${p + 1}`)!];
        const ratio = distance(a.centre, b.centre) / ((a.width + b.width) / 2);
        expect(ratio).toBeGreaterThan(0.95);
        expect(ratio).toBeLessThan(1.1);
      }
    }
  });

  test.each(DENTITIONS)("%s: the drawing is compact, landscape at about 4:3, never portrait (ruled 2026-11-14)", (dentition) => {
    expect(frameFor(dentition).height / CHART_WIDTH).toBeLessThanOrEqual(0.8);
  });

  test.each(DENTITIONS)("%s: the arches stay apart, with a clear gap between their nearest crowns", (dentition) => {
    const placed = layoutFor(dentition);
    const reach = (t: PlacedTooth) => (Math.abs(t.distal[1]) * t.width + Math.abs(t.buccal[1]) * t.depth) / 2;
    const upper = placed.filter((t) => [1, 2, 5, 6].includes(Number(t.tooth[0])));
    const lower = placed.filter((t) => [3, 4, 7, 8].includes(Number(t.tooth[0])));
    expect(Math.min(...lower.map((t) => t.centre[1] - reach(t))) - Math.max(...upper.map((t) => t.centre[1] + reach(t)))).toBeGreaterThan(15);
  });

  test("a front tooth's buccal side faces the lips, and lower molars are wider than upper", () => {
    const permanent = byTooth("PERMANENT");
    expect(permanent.get("11")!.buccal[1]).toBeLessThan(-0.9);
    expect(permanent.get("41")!.buccal[1]).toBeGreaterThan(0.9);
    expect(permanent.get("36")!.width).toBeGreaterThan(permanent.get("26")!.width);
  });

  test("mixed: each primary tooth is 70% of its own size, inside the arch from its successor and aligned with it", () => {
    const mixed = byTooth("MIXED");
    const primaryOnly = byTooth("PRIMARY");
    for (const tooth of teethOf("PRIMARY")) {
      const primary = mixed.get(tooth)!;
      const successor = mixed.get(`${Number(tooth[0]) - 4}${tooth[1]}`)!;
      expect(primary.width / primaryOnly.get(tooth)!.width).toBeCloseTo(0.7, 2);
      expect(dot(relative(primary.centre, successor), successor.buccal)).toBeLessThan(-successor.depth / 2);
      expect(Math.abs(dot(relative(primary.centre, successor), successor.distal))).toBeLessThan(successor.width / 2);
    }
  });

  test("each position has its anatomical type", () => {
    expect(["11", "12", "13", "14", "15", "16", "17", "18"].map(toothType)).toEqual(["INCISOR", "INCISOR", "CANINE", "PREMOLAR", "PREMOLAR", "MOLAR", "MOLAR", "MOLAR"]);
    expect(["51", "52", "53", "54", "55"].map(toothType)).toEqual(["INCISOR", "INCISOR", "CANINE", "MOLAR", "MOLAR"]);
  });
});
