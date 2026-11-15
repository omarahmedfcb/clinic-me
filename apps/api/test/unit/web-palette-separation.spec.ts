// Founder's review of #290 (2026-11-15): success, info and primary are three colours, not one teal. Read from index.css: each
// pair is apart in Lab hue and in deltaE, text on each soft tint clears AA, and primary, warning and danger are unchanged.
import { readFileSync } from "node:fs";
import path from "node:path";

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((raw) => {
    const c = raw / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const THEME = path.resolve(__dirname, "..", "..", "..", "web", "src", "index.css");
const MIN_HUE_DEGREES = 40;
const MIN_DELTA_E = 25;

function tokens(): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of readFileSync(THEME, "utf8").matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    found.set(match[1] as string, (match[2] as string).toLowerCase());
  }
  return found;
}

function lab(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => linear(c / 255)) as [number, number, number];
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const hue = (hex: string) => { const [, a, b] = lab(hex); return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360; };
const hueDistance = (a: string, b: string) => { const d = Math.abs(hue(a) - hue(b)); return Math.min(d, 360 - d); };
const deltaE = (a: string, b: string) => { const [x, y] = [lab(a), lab(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

describe("success, info and primary are three colours", () => {
  const theme = tokens();
  const token = (name: string) => {
    const value = theme.get(name);
    if (value === undefined) throw new Error(`index.css defines no --color-${name}`);
    return value;
  };

  test("each pair is apart in hue and in deltaE", () => {
    const pairs = [["success", "primary"], ["info", "primary"], ["success", "info"]] as const;
    const close = pairs
      .map(([a, b]) => ({ pair: `${a}/${b}`, hue: hueDistance(token(a), token(b)), deltaE: deltaE(token(a), token(b)) }))
      .filter((p) => p.hue < MIN_HUE_DEGREES || p.deltaE < MIN_DELTA_E)
      .map((p) => `${p.pair}: hue ${p.hue.toFixed(0)}deg, deltaE ${p.deltaE.toFixed(1)}`);
    expect(close).toEqual([]);
  });

  test("success reads green and info reads blue, not two more teals", () => {
    expect(hue(token("success"))).toBeGreaterThan(120);
    expect(hue(token("success"))).toBeLessThan(170);
    expect(hue(token("info"))).toBeGreaterThan(240);
    expect(hue(token("info"))).toBeLessThan(300);
  });

  test("their text clears AA on white, on the page and on their own soft tints", () => {
    const failures = ["success", "info"].flatMap((name) =>
      [["surface", token("surface")], ["surface-sunken", token("surface-sunken")], [`${name}-soft`, token(`${name}-soft`)]]
        .filter(([, bg]) => contrast(token(name), bg as string) < 4.5)
        .map(([bg]) => `${name} on ${bg as string}: ${contrast(token(name), token(bg as string)).toFixed(2)}`),
    );
    expect(failures).toEqual([]);
  });

  test("primary, warning and danger are left as they were", () => {
    expect([token("primary"), token("warning"), token("danger")]).toEqual(["#0b7a80", "#8a6318", "#b23a48"]);
    expect([token("primary-soft"), token("warning-soft"), token("danger-soft")]).toEqual(["#e6f4f3", "#fbf1df", "#fdf2f3"]);
  });
});
