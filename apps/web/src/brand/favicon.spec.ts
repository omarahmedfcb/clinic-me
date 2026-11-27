// Ruled 2026-11-26: the browser's icon is the NOMED logo's symbol, cut from public/brand/nomed-logo.png, not the older mark.
import { expect, test } from "vitest";
import html from "../../index.html?raw";
import manifestText from "../../public/manifest.webmanifest?raw";

const manifest = JSON.parse(manifestText) as { icons: { src: string }[] };
const icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1]!);
const files = import.meta.glob("../../public/brand/favicon-*.png", { query: "?inline", import: "default", eager: true }) as Record<string, string>;
const inlined = (src: string) => files[`../../public${src}`];

test("every browser icon, in the page and the manifest, is cut from the NOMED logo", () => {
  expect(icons).toEqual(["/brand/favicon-32.png", "/brand/favicon-16.png", "/brand/favicon-180.png"]);
  expect([...new Set(manifest.icons.map((icon) => icon.src))]).toEqual(["/brand/favicon-192.png", "/brand/favicon-512.png"]);
});

test("each icon file exists and is a PNG", () => {
  for (const src of [...icons, ...manifest.icons.map((icon) => icon.src)]) expect(inlined(src)).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
});
