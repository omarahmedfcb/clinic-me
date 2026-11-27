import { prisma } from "../../src/prisma/client.ts";
import { CHOICE_LABELS_AR, FIELD_LABELS_AR } from "../../src/modules/section-templates/field-labels-ar.ts";

/**
 * Ruled 2026-11-26: every specialty template field and every one of its choices has an Arabic label, shown alone on an Arabic screen.
 * The list is read from the database, every version of every template, so a field or choice added later without Arabic fails here.
 */
const ARABIC = /[؀-ۿ]/;
type Field = { key: string; choices?: string[] };

describe("the template fields' Arabic labels", () => {
  afterAll(async () => { await prisma.$disconnect(); });
  const templates = () => prisma.specialtyTemplate.findMany({ select: { code: true, version: true, fields: true } });

  test("every field of every specialty template version has an Arabic label", async () => {
    const rows = await templates();
    expect(rows.length).toBeGreaterThan(0);
    const missing = rows.flatMap((template) => (template.fields as Field[])
      .filter((field) => !ARABIC.test(FIELD_LABELS_AR[field.key] ?? ""))
      .map((field) => `${template.code} v${template.version}: ${field.key}`));
    expect(missing).toEqual([]);
  });

  test("every choice of every specialty template field has an Arabic label", async () => {
    const rows = await templates();
    const choices = rows.flatMap((template) => (template.fields as Field[]).flatMap((field) =>
      (field.choices ?? []).map((choice) => ({ where: `${template.code} v${template.version}: ${field.key} = ${choice}`, ar: CHOICE_LABELS_AR[field.key]?.[choice] ?? "" }))));
    expect(choices.length).toBeGreaterThan(20);
    expect(choices.filter((choice) => !ARABIC.test(choice.ar)).map((choice) => choice.where)).toEqual([]);
  });
});
