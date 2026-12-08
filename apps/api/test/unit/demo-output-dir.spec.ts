// The demo recorder's output guard: videos land beside the repository by default, and any path inside it is refused.
import path from "node:path";

type OutputDirFn = (root: string, requested: string | undefined, today: string) => string;
const ROOT = path.resolve("/work/clinic-os");

describe("the demo recorder's output folder", () => {
  let outputDir: OutputDirFn;

  beforeAll(async () => {
    ({ outputDir } = await import("../../../../scripts/demo/output-dir.mjs"));
  });

  test("defaults to a dated folder beside the repository, not in it", () => {
    expect(outputDir(ROOT, undefined, "2026-12-07")).toBe(path.resolve("/work/demo-videos/2026-12-07"));
  });

  test("refuses the repository itself and anything inside it", () => {
    for (const inside of [ROOT, path.join(ROOT, "docs", "demo"), path.join(ROOT, "scripts", "..", "videos")]) {
      expect(() => outputDir(ROOT, inside, "2026-12-07")).toThrow("refusing to write inside the repository");
    }
  });

  test("accepts a folder outside it, a sibling whose name merely starts the same way included", () => {
    expect(outputDir(ROOT, path.resolve("/work/clinic-os-videos"), "2026-12-07")).toBe(path.resolve("/work/clinic-os-videos"));
    expect(outputDir(ROOT, path.resolve("/elsewhere/videos"), "2026-12-07")).toBe(path.resolve("/elsewhere/videos"));
  });
});
