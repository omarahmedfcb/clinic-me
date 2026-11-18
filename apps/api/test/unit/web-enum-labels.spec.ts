// Every value of each stored enum a screen labels has a label in both languages, derived from the schema's enum, so a new value without
// one fails here instead of reaching a receipt or a record as a raw key (payment.method.OTHER had none until 2026-11-17).
import { readFileSync } from "node:fs";
import path from "node:path";
import { translate } from "../../../web/src/i18n/strings.ts";

const schema = readFileSync(path.join(__dirname, "..", "..", "prisma", "schema.prisma"), "utf8");
const valuesOf = (name: string) =>
  (new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(schema)?.[1] ?? "").split("\n").map((line) => line.trim()).filter((line) => /^[A-Z][A-Z0-9_]*$/.test(line));

const LABELLED: Record<string, string> = {
  PaymentMethod: "payment.method",
  PregnancyDating: "pregnancy.dating",
  PregnancyOutcome: "pregnancy.outcome",
  DeliveryMode: "pregnancy.mode",
  FetalMovement: "pregnancy.movement",
  DipstickResult: "pregnancy.dipstick",
  OedemaGrade: "pregnancy.oedema",
};
const cases = Object.entries(LABELLED).flatMap(([name, prefix]) => valuesOf(name).map((value) => [name, value, `${prefix}.${value}`] as const));

describe("stored enum values a screen labels", () => {
  test("every listed enum was read from the schema", () => {
    for (const name of Object.keys(LABELLED)) expect(valuesOf(name).length).toBeGreaterThan(1);
  });

  test.each(cases)("%s.%s has an Arabic and an English label", (_name, _value, key) => {
    for (const locale of ["ar", "en"] as const) expect(translate(locale, key as never)).not.toBe(key);
  });
});
