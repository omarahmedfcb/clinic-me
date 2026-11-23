import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";

/**
 * The two data migrations the second release rehearsal stopped on, applied to a database that already holds the rows they
 * rewrite: one consent and one patient whose Latin search key keeps a lone "al".
 *
 * On empty tables an unbound UPDATE never meets the audit trigger, which is why CI never saw it; production's rows did. The
 * migrations up to `20261118101500_consent_source` run first, the rows go in as they would have been, and the rest run after.
 */
const API = path.resolve(__dirname, "..", "..");
const MIGRATIONS = path.join(API, "prisma", "migrations");
const FIRST_DATA_WRITE = "20261118101500_consent_source";
const DB = "clinic_os_real_rows";
const urlFor = (name: string) => { const u = new URL(process.env["TEST_DATABASE_URL"] ?? ""); u.pathname = `/${name}`; return u.toString(); };

function deploy(migrationsDir: string): { code: number; out: string } {
  const work = path.dirname(migrationsDir);
  writeFileSync(path.join(work, "prisma.config.ts"),
    `import { defineConfig } from "prisma/config";\nexport default defineConfig({ schema: "schema.prisma", migrations: { path: "migrations" }, datasource: { url: process.env["DATABASE_URL"] } });\n`);
  cpSync(path.join(API, "prisma", "schema.prisma"), path.join(work, "schema.prisma"));
  try {
    const out = execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], {
      cwd: work, env: { ...process.env, DATABASE_URL: urlFor(DB), NODE_PATH: path.join(API, "node_modules") }, encoding: "utf8", stdio: "pipe" });
    return { code: 0, out };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? 1, out: `${failed.stdout ?? ""}${failed.stderr ?? ""}` };
  }
}

async function superuser<T>(work: (c: Client) => Promise<T>, database = DB): Promise<T> {
  const c = new Client({ connectionString: urlFor(database) });
  await c.connect();
  try { return await work(c); } finally { await c.end(); }
}

/** One row with every required column filled by a value of its type; triggers (and so foreign keys) off, as a raw load would be. */
async function insertMinimal(c: Client, table: string, values: Record<string, unknown>): Promise<void> {
  const required = (await c.query<{ column_name: string; data_type: string; udt_name: string }>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL AND is_generated = 'NEVER'`, [table])).rows;
  const filler = async (column: { column_name: string; data_type: string; udt_name: string }): Promise<unknown> => {
    if (column.data_type === "uuid") return "00000000-0000-7000-8000-000000000001";
    if (column.data_type === "USER-DEFINED") return (await c.query(`SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = $1 ORDER BY enumsortorder LIMIT 1`, [column.udt_name])).rows[0]?.enumlabel;
    if (/timestamp|date/.test(column.data_type)) return "2026-11-01T10:00:00Z";
    if (/integer|numeric|bigint|smallint/.test(column.data_type)) return 1;
    if (column.data_type === "boolean") return false;
    if (/json/.test(column.data_type)) return "{}";
    if (column.data_type === "ARRAY") return "{}";
    return "x";
  };
  const row: Record<string, unknown> = {};
  for (const column of required) row[column.column_name] = await filler(column);
  Object.assign(row, values);
  const columns = Object.keys(row);
  await c.query(`INSERT INTO ${table} (${columns.map((name) => `"${name}"`).join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
}

const describeRoundTrip = process.env["TEST_CANNOT_CREATE_DATABASES"] === "1" ? describe.skip : describe;

describeRoundTrip("data migrations on a database that already holds the rows they rewrite", () => {
  const work = mkdtempSync(path.join(tmpdir(), "real-rows-"));
  const migrations = path.join(work, "migrations");
  const names = readdirSync(MIGRATIONS).filter((name) => existsSync(path.join(MIGRATIONS, name, "migration.sql"))).sort();
  const copy = (filter: (name: string) => boolean) => {
    for (const name of names.filter(filter)) cpSync(path.join(MIGRATIONS, name), path.join(migrations, name), { recursive: true });
    cpSync(path.join(MIGRATIONS, "migration_lock.toml"), path.join(migrations, "migration_lock.toml"));
  };
  const ids = { tenant: "00000000-0000-7000-8000-0000000000a1", patient: "00000000-0000-7000-8000-0000000000b1", consent: "00000000-0000-7000-8000-0000000000c1" };
  let second: { code: number; out: string } = { code: -1, out: "" };

  beforeAll(async () => {
    await superuser(async (c) => { await c.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await c.query(`CREATE DATABASE ${DB}`); }, "postgres");
    copy((name) => name < FIRST_DATA_WRITE);
    const first = deploy(migrations);
    if (first.code !== 0) throw new Error(`the migrations before ${FIRST_DATA_WRITE} did not apply: ${first.out.slice(-400)}`);
    await superuser(async (c) => {
      await c.query("SET session_replication_role = replica");
      await insertMinimal(c, "tenants", { id: ids.tenant, name: "Real Rows Clinic", slug: "real-rows", phone: "+201000000000", address: "Cairo",
        country: "EG", currency: "EGP", timezone: "Africa/Cairo" });
      await insertMinimal(c, "patients", { id: ids.patient, tenant_id: ids.tenant, full_name_ar: "Mohamed", phone_e164: "+201000000001",
        name_search_latin: "mohamed al sayed" });
      await insertMinimal(c, "consents", { id: ids.consent, tenant_id: ids.tenant, patient_id: ids.patient });
    });
    copy((name) => name >= FIRST_DATA_WRITE);
    second = deploy(migrations);
  }, 300_000);

  afterAll(async () => {
    await superuser((c) => c.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`), "postgres");
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch (error) {
      console.warn(`real-rows: the temporary directory ${work} stays behind (${(error as Error).message}); nothing under test depends on it`);
    }
  });

  test("migrate deploy applies the rest, the two data migrations included, with the rows present", () => {
    expect(second.out).not.toMatch(/refusing to write/);
    expect(second.code).toBe(0);
  });

  test("the consent gains its source, and the patient's key loses its lone article", async () => {
    expect(await superuser(async (c) => (await c.query("SELECT source FROM consents WHERE id = $1", [ids.consent])).rows[0])).toEqual({ source: "WHATSAPP_CHAT" });
    expect(await superuser(async (c) => (await c.query("SELECT name_search_latin FROM patients WHERE id = $1", [ids.patient])).rows[0])).toEqual({ name_search_latin: "mohamed sayed" });
  });

  test("a clinic that existed before the expenses migration gets its six built-in categories, created as the system actor", async () => {
    const rows = await superuser(async (c) => (await c.query<{ builtin_key: string; is_system: boolean }>(
      `SELECT k.builtin_key::text, a.actor_user_id = system_actor_id() AS is_system FROM expense_categories k
         JOIN audit_logs a ON a.entity_id = k.id AND a.action = 'CREATE' WHERE k.tenant_id = $1 ORDER BY 1`, [ids.tenant])).rows);
    expect(rows).toEqual(["CLINIC_ASSETS", "CONSUMABLES", "MAINTENANCE", "OTHER", "RENT", "SALARIES"].map((builtin_key) => ({ builtin_key, is_system: true })));
  });

  test("both rewrites are audited as the system actor, and the binding does not outlive the migration", async () => {
    const actors = await superuser(async (c) => (await c.query<{ entity_type: string; is_system: boolean }>(
      `SELECT entity_type, actor_user_id = system_actor_id() AS is_system FROM audit_logs
        WHERE action = 'UPDATE' AND entity_id IN ($1, $2) ORDER BY entity_type`, [ids.consent, ids.patient])).rows);
    expect(actors).toEqual([{ entity_type: "consents", is_system: true }, { entity_type: "patients", is_system: true }]);
  });
});
