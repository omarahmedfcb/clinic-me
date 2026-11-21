// Ruled 2026-11-21: a specialty whose records read vitals can never hide them, in SQL; and a drug the public list lacks is added inline to
// the clinic's own list, searched beside the public one as clinic-added, once per clinic, and invisible to every other clinic.
import { Client } from "pg";
import { addClinicDrug, searchClinicDrugs } from "../../src/modules/clinical/clinic-drugs.ts";
import { prisma } from "../../src/prisma/client.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const asMigrationRole = async <T>(fn: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
  await client.connect();
  try { return await fn(client); } finally { await client.end(); }
};

describe("the vitals section in a template version", () => {
  test("DENTISTRY's and ENT's newest versions hide vitals; every other specialty's newest shows them", async () => {
    const rows = await asMigrationRole((client) => client.query<{ code: string; show_vitals: boolean }>(
      `SELECT DISTINCT ON (code) code, show_vitals FROM specialty_templates ORDER BY code, version DESC`));
    const hidden = rows.rows.filter((row) => !row.show_vitals).map((row) => row.code).sort();
    expect(hidden).toEqual(["DENTISTRY", "ENT"]);
  });

  test.each(["OBGYN", "NUTRITION", "PAEDIATRICS"])("%s can never hide vitals: a version that tries is refused", async (code) => {
    await expect(asMigrationRole((client) => client.query(
      `INSERT INTO specialty_templates (code, version, fields, show_vitals)
       SELECT code, max(version) + 100, '[]'::jsonb, false FROM specialty_templates WHERE code = $1 GROUP BY code`, [code])))
      .rejects.toThrow(/specialty_templates_vitals_kept_where_read/);
    await expect(asMigrationRole((client) => client.query(`UPDATE specialty_templates SET show_vitals = false WHERE code = $1`, [code])))
      .rejects.toThrow(/specialty_templates_vitals_kept_where_read/);
  });
});

describe("a clinic's own drugs", () => {
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  const caller = (fixture: ClinicFixture) => ({ tenantId: fixture.tenantId, actor: actorFor(fixture.userId), role: "DOCTOR" as const, membershipId: fixture.membershipId });

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
  });

  afterAll(async () => {
    await teardownClinic(clinic);
    await teardownClinic(other);
    await prisma.$disconnect();
  });

  test("added with a name and a strength, found again marked clinic-added, once however often it is added", async () => {
    const added = await addClinicDrug(caller(clinic), { name: "  Zentrocal  ", strength: "500 mg" });
    expect(added).toEqual({ name: "Zentrocal", arabic: "", scientific: null, strength: "500 mg", clinicAdded: true });
    expect(await addClinicDrug(caller(clinic), { name: "zentrocal", strength: "500 MG" })).toMatchObject({ name: "Zentrocal", strength: "500 mg" });
    expect(await searchClinicDrugs(caller(clinic), "zentro")).toEqual([added]);
    const stored = await asMigrationRole(async (client) => {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [clinic.tenantId]);
      const counted = await client.query(`SELECT count(*)::int AS n FROM clinic_drugs WHERE tenant_id = $1`, [clinic.tenantId]);
      await client.query("ROLLBACK");
      return counted;
    });
    expect(stored.rows[0].n).toBe(1);
  });

  test("another clinic never sees it", async () => {
    await addClinicDrug(caller(clinic), { name: "Privatol", strength: null });
    expect(await searchClinicDrugs(caller(other), "Privatol")).toEqual([]);
  });
});
