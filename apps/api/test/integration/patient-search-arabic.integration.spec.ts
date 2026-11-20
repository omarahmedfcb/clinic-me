// Ruled 2026-11-20: «على» found every «السيد» patient through a lone "al" in their Latin key. An Arabic-script query now searches the
// Arabic key only, a Latin one both; the key never keeps a lone article; short queries keep matching prefixes. Plus the migration's parity.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generateFixturePhone } from "../fixture-phone.ts";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { searchPatients, type CallerContext } from "../../src/modules/patients/patients.service.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const REBUILD = readFileSync(join(process.cwd(), "prisma/migrations/20261120170900_search_key_without_lone_article/migration.sql"), "utf8");

describe("Arabic patient search (ruled 2026-11-20)", () => {
  let clinic: ClinicFixture;
  let nile: ClinicFixture;
  let caller: CallerContext;
  const ids: Record<string, string> = {};
  const names = ["سامح السيد", "زينب السيد", "علي حسن", "خالد جرجس عبد الرحمن", "محمد عبد الرحمن", "أحمد سيد شعبان", "أميرة الديب", "محمود فتحي"];
  // Shaped like the founder's Nile clinic: «السيد» patients and nobody named علي, so no strong match hides a weak one.
  const nileNames = ["سامح السيد", "زينب السيد", "خديجة السيد", "محمود فتحي"];
  const found = async (query: string, where: ClinicFixture = clinic) =>
    (await searchPatients({ tenantId: where.tenantId, actor: actorFor(where.userId) }, query)).map((row) => row.fullNameAr).sort();
  const add = async (where: ClinicFixture, fullNameAr: string) => {
    const id = randomUUID();
    await withTenant(where.tenantId, actorFor(where.userId), (tx) => tx.patient.create({
      data: injected({ id, fullNameAr, nameSearchLatin: latinSearchKey(fullNameAr, null), phoneE164: generateFixturePhone("+2011"), relationshipToContact: "SELF", status: "ACTIVE" }),
    }));
    return id;
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    nile = await seedClinic();
    caller = { tenantId: clinic.tenantId, actor: actorFor(clinic.userId) };
    for (const fullNameAr of names) ids[fullNameAr] = await add(clinic, fullNameAr);
    for (const fullNameAr of nileNames) await add(nile, fullNameAr);
  });

  afterAll(async () => {
    await teardownClinic(clinic);
    await teardownClinic(nile);
    await prisma.$disconnect();
  });

  test("«على» returns no «السيد» patient, in a clinic with nobody named علي", async () => {
    expect((await found("على", nile)).filter((name) => name.includes("السيد"))).toEqual([]);
  });

  test("«على» finds علي where there is one", async () => {
    expect(await found("على")).toContain("علي حسن");
  });

  test("a Latin «Ali» returns no «السيد» patient either, in a clinic with nobody named علي", async () => {
    expect((await found("Ali", nile)).filter((name) => name.includes("السيد"))).toEqual([]);
  });

  test("«عبد الرحمن» finds the two who carry it", async () => {
    expect(await found("عبد الرحمن")).toEqual(["خالد جرجس عبد الرحمن", "محمد عبد الرحمن"].sort());
  });

  test("«أحمد» and «احمد» are one search", async () => {
    const withHamza = await found("أحمد");
    expect(withHamza).toContain("أحمد سيد شعبان");
    expect(await found("احمد")).toEqual(withHamza);
  });

  test("a Latin «Ali» still finds علي through the Latin key", async () => {
    expect(await found("Ali")).toContain("علي حسن");
  });

  test("an empty query returns nobody, not everybody", async () => {
    expect(await found("")).toEqual([]);
    expect(await found("   ")).toEqual([]);
  });

  test("a short query keeps matching name prefixes: «أم» finds أميرة", async () => {
    expect(await found("أم")).toContain("أميرة الديب");
  });

  test("the migration rebuilds an old key exactly as latinSearchKey now builds it", async () => {
    const id = ids["سامح السيد"]!;
    const old = "sameh el sayed elsayed al";
    const [row] = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE patients SET name_search_latin = $1 WHERE id = $2::uuid`, old, id);
      await tx.$executeRawUnsafe(REBUILD.replace(/^--.*$/gm, ""));
      return tx.$queryRawUnsafe<{ key: string }[]>(`SELECT name_search_latin AS key FROM patients WHERE id = $1::uuid`, id);
    });
    expect(row?.key).toBe(latinSearchKey("سامح السيد", null));
    expect(row?.key).toBe("sameh sayed elsayed");
  });
});
