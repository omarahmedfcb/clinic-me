// G1a's backfill in a throwaway database (ruled 2026-11-03): a clinic already past one doctor is allowed exactly the active
// records it has, admin-doctors included, so nothing live breaks on deploy, and the trigger holds from that number on.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Client } from "pg";
import { runDownMigration } from "../../scripts/down-migration.ts";

const NAME = "20261104120000_doctor_limit";
const API_ROOT = path.resolve(__dirname, "..", "..");
const MIGRATIONS = path.join(API_ROOT, "prisma", "migrations");
const DATABASE = "clinic_os_doctor_limit";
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

describeRoundTrip("the doctor limit migration: a live clinic keeps every doctor it has", () => {
  const busy = randomUUID();
  const empty = randomUUID();
  const roles = ["DOCTOR", "DOCTOR", "DOCTOR", "ADMIN", "DOCTOR"];
  const people = roles.map(() => randomUUID());

  beforeAll(async () => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`, [], serverUrl);
    await query(`CREATE DATABASE ${DATABASE}`, [], serverUrl);
    deploy();
    await runDownMigration(url, MIGRATIONS, NAME);
    // Five doctor records: four active, one an admin-doctor (release D), and the fifth inactive.
    const users = people.map((id, i) => `('${id}', '+2010000000${i + 10}', 'x', 'Person ${i}', 'ACTIVE', now())`).join(", ");
    const memberships = people.map((id, i) => `('${id}', '${id}', '${busy}', '${roles[i]}', 'ACTIVE', now())`).join(", ");
    const doctors = people.map((id, i) => `('${id}', '${busy}', '${id}', 'GP', 'L${i}', 'Dr.', ${i < 4 ? "true" : "false"}, now())`).join(", ");
    await query(`
      INSERT INTO tenants (id, name, slug, phone, address, locale, currency, status, settings, updated_at, country) VALUES
        ('${busy}',  'Busy',  'busy-${busy}',   '+201000000001', 'Cairo', 'ar', 'EGP', 'ACTIVE', '{}', now(), 'EG'),
        ('${empty}', 'Empty', 'empty-${empty}', '+201000000002', 'Cairo', 'ar', 'EGP', 'ACTIVE', '{}', now(), 'EG');
      INSERT INTO users (id, phone_e164, password_hash, full_name, status, updated_at) VALUES ${users};
      INSERT INTO memberships (id, user_id, tenant_id, role, status, updated_at) VALUES ${memberships};
      INSERT INTO doctors (id, tenant_id, membership_id, specialty, license_number, title, is_active, updated_at) VALUES ${doctors};`);
    deploy();
  }, 240_000);

  afterAll(async () => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`, [], serverUrl);
  });

  test("each clinic is allowed its active doctors, admin-doctor included, and never fewer than one", async () => {
    const rows = await query<{ id: string; max_doctors: number }>("SELECT id, max_doctors FROM tenants WHERE id = ANY($1)", [[busy, empty]]);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.max_doctors]))).toEqual({ [busy]: 4, [empty]: 1 });
  });

  test("from that number on the trigger holds: the inactive doctor cannot come back without a raise", async () => {
    await expect(query("UPDATE doctors SET is_active = true WHERE id = $1", [people[4]])).rejects.toThrow(/doctor limit reached/);
  });
});
