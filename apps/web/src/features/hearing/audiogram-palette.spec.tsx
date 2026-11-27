// Ruled 2026-11-26: the audiogram keeps its stroke widths and takes the clinical convention in the design palette: right ear the palette's
// red with O markers, left ear the palette's blue with X markers, grid and labels in muted ink tones.
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Audiogram } from "./Audiogram.tsx";
import type { Audiogram as Value } from "./hearing-rules.ts";

afterEach(cleanup);
const point = { db: 30, masked: false, noResponse: false };
const VALUE = { right: { air: { "1000": point }, bone: {} }, left: { air: { "1000": point }, bone: {} } } as unknown as Value; // rtl-allow-physical: anatomical ears
const INK = new Set(["var(--color-ink-muted)", "var(--color-ink-subtle)"]);

test("right ear: the palette's red, an O; left ear: the palette's blue, an X; widths unchanged", () => {
  render(<Audiogram value={VALUE} />);
  const right = screen.getByTestId("audiogram-right-air-point").firstElementChild as SVGElement;
  const left = screen.getByTestId("audiogram-left-air-point").firstElementChild as SVGElement;
  expect([right.tagName, right.getAttribute("stroke"), right.getAttribute("stroke-width")]).toEqual(["circle", "var(--color-danger)", "1.6"]);
  expect([left.tagName, left.getAttribute("stroke"), left.getAttribute("stroke-width")]).toEqual(["path", "var(--color-info)", "1.6"]);
  expect(left.getAttribute("d")).toMatch(/^M.*L.*M.*L/);
  expect(screen.getByTestId("audiogram-right-air-line").getAttribute("stroke")).toBe("var(--color-danger)");
  expect(screen.getByTestId("audiogram-left-air-line").getAttribute("stroke-width")).toBe("1.2");
});

test("every grid line and every label is a muted ink tone", () => {
  const { container } = render(<Audiogram value={VALUE} />);
  const lines = [...container.querySelectorAll("line")];
  const labels = [...container.querySelectorAll("text")];
  expect(lines.length).toBeGreaterThan(10);
  expect(labels.length).toBeGreaterThan(10);
  expect(lines.map((line) => line.getAttribute("stroke")).filter((stroke) => !INK.has(stroke ?? ""))).toEqual([]);
  expect(labels.map((label) => label.getAttribute("fill")).filter((fill) => !INK.has(fill ?? ""))).toEqual([]);
});
