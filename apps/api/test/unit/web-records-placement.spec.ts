// CHARTS-DESIGN §5.6 and §11.0 (ruled 2026-11-18): reception sees no clinical record, vaccinations included. The routes refuse reception
// (vaccinations/pregnancy/eyes integration specs); this holds the screens: the record buttons are imported only by doctor-facing views.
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

describe("where the specialty records are shown", () => {
  const files = sourceFiles(WEB).map((full) => ({ relative: path.relative(WEB, full).replace(/\\/g, "/"), text: readFileSync(full, "utf8") }));
  const importers = (module: string) =>
    files.filter((file) => new RegExp(`from\\s+["'][^"']*/${module}\\.tsx?["']`).test(file.text)).map((file) => file.relative).sort();

  test("reception's patient page imports no record, its button or its menu", () => {
    const page = files.find((file) => file.relative === "features/patients/PatientDetailPage.tsx");
    expect(page).toBeDefined();
    for (const module of ["VaccinationsButton", "PregnancyButton", "EyesButton", "RecordsMenu"]) expect(page!.text).not.toMatch(new RegExp(`/${module}\\.tsx`));
  });

  test("the vaccination button is reached only from the records menu and the paediatric section, both doctor-only", () => {
    expect(importers("VaccinationsButton")).toEqual(["features/records/RecordsMenu.tsx", "features/visits/SpecialtySections.tsx"]);
  });
});
