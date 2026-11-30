// DESIGN-SYSTEM.md v2 §1, §3, §6: the tokens the v2 primitives name, read from index.css and fonts.css, because a utility naming an
// undefined token renders nothing at all and no other test would notice; and every motion stops under prefers-reduced-motion.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const WEB = path.resolve(__dirname, "..", "..", "..", "web");
const css = (): string => readFileSync(path.join(WEB, "src", "index.css"), "utf8");
const theme = (): string => /@theme\s*\{([\s\S]*?)\n\}/.exec(css())?.[1] ?? "";

describe("design system v2 tokens", () => {
  test("the page background is its own surface token, a light cool grey-green", () => {
    expect(/--color-surface-page:\s*#f2f6f5;/.test(theme())).toBe(true);
    expect(/html\s*\{[^}]*var\(--color-surface-page\)/.test(css())).toBe(true);
  });

  test("cards are 14 px with a soft shadow token", () => {
    expect(/--radius-card:\s*0\.875rem;/.test(theme())).toBe(true);
    expect(/--shadow-card:\s*[^;]+;/.test(theme())).toBe(true);
  });

  test("headings are Cairo, self-hosted, and the body sets tabular digits", () => {
    expect(/--font-heading:\s*"Cairo"/.test(theme())).toBe(true);
    const fonts = readFileSync(path.join(WEB, "src", "fonts.css"), "utf8");
    const cairo = /font-family: "Cairo";[\s\S]*?url\("\/fonts\/([^"]+)"\)/.exec(fonts)?.[1];
    expect(cairo).toBeDefined();
    expect(existsSync(path.join(WEB, "public", "fonts", cairo as string))).toBe(true);
    expect(/body\s*\{[^}]*font-variant-numeric:\s*tabular-nums/.test(css())).toBe(true);
  });

  test("the motion classes exist and every one of them is switched off under prefers-reduced-motion", () => {
    const motion = ["motion-rise", "motion-fold"];
    for (const name of motion) expect({ name, defined: new RegExp(`\\.${name}\\s*\\{`).test(css()) }).toEqual({ name, defined: true });
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css())?.[1] ?? "";
    for (const name of [...motion, "drawer"]) expect({ name, stopped: reduced.includes(name) }).toEqual({ name, stopped: true });
    expect(reduced).toContain("animation: none");
  });

  test("the drawer slides in over 200 ms", () => {
    const overlays = readFileSync(path.join(WEB, "src", "design-system", "overlays.tsx"), "utf8");
    expect(overlays).toContain("animate-[drawer-in_200ms_ease-out]");
  });
});
