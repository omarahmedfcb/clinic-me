// Ruled 2026-11-26: a dialog sits above every sticky or fixed element on any screen (the visit's sticky patient card hid the history).
// Every z-index on a sticky or fixed class string in the source is read, so a new sticky bar cannot climb over a dialog unseen.
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Drawer, Modal } from "./overlays.tsx";

afterEach(cleanup);
const sources = import.meta.glob(["../**/*.tsx", "!../**/*.spec.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const zOf = (classes: string): number | null => {
  const match = /(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?:\s|$)/.exec(classes);
  return match === null ? null : Number(match[1] ?? match[2]);
};
const layered = (kind: "sticky" | "fixed") => Object.entries(sources).flatMap(([file, text]) =>
  [...text.matchAll(/(["'`])([^"'`\n]*)\1/g)].map((m) => m[2]!).filter((cls) => cls.split(/\s+/).includes(kind))
    .map((cls) => ({ file, cls, z: zOf(cls) ?? 0 })));

function dialogLayers(): number[] {
  const dialog = screen.getByRole("dialog");
  const overlay = document.querySelector("[data-state='open']:not([role='dialog'])") as HTMLElement;
  return [zOf(dialog.className) ?? 0, zOf(overlay.className) ?? 0];
}

test("the source has sticky elements to compare with, so the check is not vacuous", () => {
  expect(layered("sticky").some((row) => row.file.endsWith("PatientHeader.tsx"))).toBe(true);
});

for (const [name, open] of [
  ["Modal", () => render(<Modal open onOpenChange={() => {}} title="t">body</Modal>)],
  ["Drawer", () => render(<Drawer open onOpenChange={() => {}} title="t">body</Drawer>)],
] as const) {
  test(`${name}: its panel and backdrop sit above every sticky and every other fixed element`, () => {
    open();
    const [panel, backdrop] = dialogLayers();
    const others = [...layered("sticky"), ...layered("fixed").filter((row) => !row.file.endsWith("overlays.tsx") && !row.file.endsWith("Toast.tsx"))];
    for (const row of others) {
      expect(panel, `${row.file}: ${row.cls}`).toBeGreaterThan(row.z);
      expect(backdrop, `${row.file}: ${row.cls}`).toBeGreaterThan(row.z);
    }
  });
}

test("a toast still shows above an open dialog", () => {
  render(<Modal open onOpenChange={() => {}} title="t">body</Modal>);
  const [panel] = dialogLayers();
  const toast = layered("fixed").find((row) => row.file.endsWith("Toast.tsx"))!;
  expect(toast.z).toBeGreaterThan(panel!);
});
