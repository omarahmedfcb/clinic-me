// Release F1: the free-text specialty maps only on an exact spelling (trimmed, English case-folded), in a throwaway database.
// What exact matching misses is the point: a wrong mapping would put the wrong fields on a doctor's form; a missing one waits.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Client } from "pg";
import { runDownMigration } from "../../scripts/down-migration.ts";

const NAME = "20261103101800_doctor_specialties";
const API_ROOT = path.resolve(__dirname, "..", "..");
const MIGRATIONS = path.join(API_ROOT, "prisma", "migrations");
const DATABASE = "clinic_os_doctor_specialties";
const serverUrl = process.env["TEST_DATABASE_URL"] ?? "";
const url = (() => {
  const target = new URL(serverUrl);
  target.pathname = `/${DATABASE}`;
  return target.toString();
})();

async function query<T = Record<string, unknown>>(text: string, params: unknown[] = [], on = url): Promise<T[]> {
  const client = new Client({ connectionString: on });
  await client.connect();
  try {
    await client.query("SELECT set_config('app.current_actor_id', system_actor_id()::text, false)").catch(() => undefined);
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

const deploy = (): void => {
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
};

const describeRoundTrip = process.env["TEST_CANNOT_CREATE_DATABASES"] === "1" ? describe.skip : describe;

describeRoundTrip("the doctor-specialties migration maps only exact spellings", () => {
  const tenant = randomUUID();
  const cases: { text: string; expected: string | null; doctor: string }[] = [
    { text: "الأمراض الجلدية", expected: "DERMATOLOGY", doctor: randomUUID() },
    { text: "  Dermatology ", expected: "DERMATOLOGY", doctor: randomUUID() },
    { text: "طب الأسرة", expected: "FAMILY_MEDICINE", doctor: randomUUID() },
    { text: "جلدية وتجميل", expected: null, doctor: randomUUID() },
    { text: "أطفال وحديثي الولادة", expected: null, doctor: randomUUID() },
    { text: "Dermatologist", expected: null, doctor: randomUUID() },
  ];

  beforeAll(async () => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`, [], serverUrl);
    await query(`CREATE DATABASE ${DATABASE}`, [], serverUrl);
    deploy();
    await runDownMigration(url, MIGRATIONS, NAME);
    await query(
      // max_doctors: room for the six doctors below; G1a's limit is applied here and tested in doctor-limit.
      `INSERT INTO tenants (id, name, slug, phone, address, locale, currency, status, settings, updated_at, country, max_doctors) VALUES ($1::uuid, 'Clinic', 'spec-' || $1::text, '+201000000001', 'Cairo', 'ar', 'EGP', 'ACTIVE', '{}', now(), 'EG', 50)`,
      [tenant],
    );
    for (const [i, c] of cases.entries()) {
      await query(`INSERT INTO users (id, phone_e164, password_hash, full_name, status, updated_at) VALUES ($1, $2, 'x', 'Doctor', 'ACTIVE', now())`, [c.doctor, `+2010099988${String(i).padStart(2, "0")}`]);
      await query(`INSERT INTO memberships (id, user_id, tenant_id, role, status, updated_at) VALUES ($1, $1, $2, 'DOCTOR', 'ACTIVE', now())`, [c.doctor, tenant]);
      await query(`INSERT INTO doctors (id, tenant_id, membership_id, specialty, license_number, title, updated_at) VALUES ($1, $2, $1, $3, $4, 'Dr.', now())`, [c.doctor, tenant, c.text, `L${i}`]);
    }
    deploy();
  }, 240_000);

  afterAll(async () => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`, [], serverUrl);
  });

  test("an exact spelling maps to its code; a near miss, a combination or an ambiguous one is left for an admin", async () => {
    const rows = await query<{ doctor_id: string; code: string; position: number }>("SELECT doctor_id, code, position FROM doctor_specialties WHERE tenant_id = $1", [tenant]);
    for (const c of cases) {
      const mapped = rows.filter((row) => row.doctor_id === c.doctor);
      expect([c.text, mapped.map((row) => row.code)]).toEqual([c.text, c.expected === null ? [] : [c.expected]]);
    }
    expect(rows.every((row) => row.position === 1)).toBe(true);
  });

  test("the database refuses a code outside the eleven", async () => {
    const tried = await query(`INSERT INTO doctor_specialties (id, tenant_id, doctor_id, code, position) VALUES ($1, $2, $3, 'NEUROLOGY', 2)`, [randomUUID(), tenant, cases[0]!.doctor]).then(
      () => "no error",
      (error: Error) => error.message,
    );
    expect(tried).toContain("doctor_specialties_code_listed");
  });
});
