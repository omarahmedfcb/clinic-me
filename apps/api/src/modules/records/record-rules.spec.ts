// CHARTS-DESIGN §11.0, pinned: a record is reached only through its own specialty being assigned; two specialties reach two records.
import { mayUse } from "./record-rules.ts";

describe("the specialty records' gate", () => {
  test("a record is reached only through its own specialty; two specialties reach two records", () => {
    expect(mayUse("eyes", ["OPHTHALMOLOGY"])).toBe(true);
    expect(mayUse("pregnancy", ["OPHTHALMOLOGY"])).toBe(false);
    expect(mayUse("vaccinations", ["FAMILY_MEDICINE"])).toBe(false);
    expect(mayUse("vaccinations", ["FAMILY_MEDICINE", "PAEDIATRICS"])).toBe(true);
    expect((["pregnancy", "vaccinations", "eyes"] as const).filter((kind) => mayUse(kind, ["OBGYN", "PAEDIATRICS"]))).toEqual(["pregnancy", "vaccinations"]);
  });
});
