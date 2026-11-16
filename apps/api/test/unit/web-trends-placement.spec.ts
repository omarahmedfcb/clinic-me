// CHARTS-DESIGN §6 (T): trends appear on the past visit and the doctor's record, never on a reception card. The route refuses reception
// (visit-trends.integration.spec.ts); this holds the screens: only those two doctor-only views may import the panel or its loader.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const WEB = path.resolve(__dirname, "..", "..", "..", "web", "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("where the trends are shown", () => {
  const files = sourceFiles(WEB).map((full) => ({ relative: path.relative(WEB, full).replace(/\\/g, "/"), text: readFileSync(full, "utf8") }));
  const importers = (module: string) =>
    files.filter((file) => new RegExp(`from\\s+["'][^"']*/${module}\\.tsx?["']`).test(file.text)).map((file) => file.relative).sort();

  test("the panel is imported by the past visit and the doctor's record, and by nothing a receptionist opens", () => {
    expect(importers("TrendsPanel")).toEqual(["features/visits/MyPatientRecord.tsx", "features/visits/VisitDetailView.tsx"]);
  });

  test("the loader and the chart are the panel's own, so no other screen can draw a trend around it", () => {
    expect(importers("trends-api")).toEqual(["features/visits/TrendChart.tsx", "features/visits/TrendsPanel.tsx"]);
    expect(importers("TrendChart")).toEqual(["features/visits/TrendsPanel.tsx"]);
  });

  test("the guard reads real sources, so an empty pass is impossible", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((file) => file.relative === "features/patients/PatientDetailPage.tsx")).toBe(true);
  });
});
