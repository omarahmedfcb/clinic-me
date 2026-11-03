// The external-accounts migration's backfill on a clinic already live on WhatsApp, in a throwaway database: a connected
// clinic must come out enabled, or its bot goes dark on deploy. Reversing under clinic_os_test would disturb later specs.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Client } from "pg";
import { runDownMigration } from "../../scripts/down-migration.ts";

const NAME = "20261102075000_clinic_external_accounts";
const API_ROOT = path.resolve(__dirname, "..", "..");
const MIGRATIONS = path.join(API_ROOT, "prisma", "migrations");
const DATABASE = "clinic_os_external_accounts";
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

describeRoundTrip("the external-accounts migration: a clinic live on WhatsApp stays live through the deploy", () => {
  const live = randomUUID();
  const quiet = randomUUID();
  const bot = randomUUID();
  const credential = randomUUID();

  beforeAll(async () => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`, [], serverUrl);
    await query(`CREATE DATABASE ${DATABASE}`, [], serverUrl);
    deploy();
    await runDownMigration(url, MIGRATIONS, NAME);
    await query(`
      INSERT INTO tenants (id, name, slug, phone, address, locale, currency, status, settings, updated_at, country) VALUES
        ('${live}',  'Live',  'live-${live}',   '+201000000001', 'Cairo', 'ar', 'EGP', 'ACTIVE', '{}', now(), 'EG'),
        ('${quiet}', 'Quiet', 'quiet-${quiet}', '+201000000002', 'Cairo', 'ar', 'EGP', 'ACTIVE', '{}', now(), 'EG');
      INSERT INTO users (id, phone_e164, password_hash, full_name, status, updated_at) VALUES ('${bot}', '+201009998877', 'x', 'Bot', 'ACTIVE', now());
      INSERT INTO memberships (id, user_id, tenant_id, role, status, updated_at) VALUES ('${bot}', '${bot}', '${live}', 'AI_AGENT', 'ACTIVE', now());
      INSERT INTO bot_credentials (id, tenant_id, membership_id, secret_hash, issued_by_user_id, updated_at)
        VALUES ('${credential}', '${live}', '${bot}', 'x', system_actor_id(), now());
      INSERT INTO whatsapp_connections (id, tenant_id, waba_id, phone_number_id, access_token_enc, bot_credential_id, bot_secret_enc)
        VALUES ('${randomUUID()}', '${live}', 'waba', 'pnid-${live}', 'enc', '${credential}', 'enc');`);
    deploy();
  }, 240_000);

  afterAll(async () => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`, [], serverUrl);
  });

  test("a clinic with a WhatsApp connection is enabled by the backfill, one without stays disabled", async () => {
    const rows = await query<{ id: string; whatsapp_enabled: boolean }>("SELECT id, whatsapp_enabled FROM tenants WHERE id = ANY($1)", [[live, quiet]]);
    const enabled = Object.fromEntries(rows.map((r) => [r.id, r.whatsapp_enabled]));
    expect(enabled).toEqual({ [live]: true, [quiet]: false });
  });
});
