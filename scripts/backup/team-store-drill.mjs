// G2b: proves the team messages' store is in the nightly backup end to end: one team file referenced by the database is
// archived, restored and opened, and a backup that missed the store fails the drill. `node scripts/backup/team-store-drill.mjs`.
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const API = path.join(ROOT, "apps", "api");
const HERE = import.meta.dirname;
const require_ = createRequire(path.join(API, "package.json"));
const { Client } = require_("pg");

const COMPOSE = ["compose", "-f", path.join(HERE, "docker-compose.drill.yml")];
const SOURCE_DB = "clinic_os_team_store_drill";
const BUCKET = "clinic-os-backups";
const MINIO = "http://minio:9000";
const log = (message) => process.stdout.write(`team-drill: ${message}\n`);
const failures = [];
const check = (condition, description) => {
  if (!condition) failures.push(description);
  log(`  ${condition ? "ok  " : "FAIL"} ${description}`);
};
const docker = (args) => execFileSync("docker", args, { cwd: HERE, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const read = (key, text) => new RegExp(`^${key}\\s*=\\s*"?([^"\\r\\n]+)"?`, "m").exec(text)?.[1];
const swap = (url, database) => url.replace(/\/[^/?]+(\?|$)/, `/${database}$1`);
const containerUrl = (url) => url.replace(/@[^/]+\//, "@clinic-os-postgres-1:5432/").replace(/\?.*$/, "");

const env = existsSync(path.join(API, ".env")) ? readFileSync(path.join(API, ".env"), "utf8") : "";
const superUrl = process.env["DATABASE_URL"] ?? read("DATABASE_URL", env);
const appUrl = process.env["APP_DATABASE_URL"] ?? read("APP_DATABASE_URL", env);
if (!superUrl || !appUrl) throw new Error("DATABASE_URL and APP_DATABASE_URL must be set (apps/api/.env).");

/** One run in the backup image; `mounts` adds `-v` pairs, `outcome` keeps a failing run's output instead of throwing. */
function inImage(service, extraEnv = {}, { entrypoint, mounts = [], outcome = false } = {}) {
  const args = [...COMPOSE, "run", "--rm", "--no-deps"];
  for (const [key, value] of Object.entries(extraEnv)) args.push("-e", `${key}=${value}`);
  for (const mount of mounts) args.push("-v", mount);
  if (entrypoint) args.push("--entrypoint", entrypoint);
  args.push(service);
  try {
    const output = docker(args);
    return outcome ? { ok: true, output } : output;
  } catch (error) {
    if (!outcome) throw error;
    return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

async function sql(url, statements) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

async function main() {
  log("MinIO, a rebuilt backup image, an age identity, a clean bucket");
  docker([...COMPOSE, "up", "-d", "minio"]);
  docker([...COMPOSE, "build", "backup", "drill"]);
  const identityPath = path.join(HERE, "drill-identity.txt");
  if (!existsSync(identityPath)) writeFileSync(identityPath, inImage("backup", {}, { entrypoint: "age-keygen" }));
  const recipient = /public key: (age1[a-z0-9]+)/.exec(readFileSync(identityPath, "utf8"))?.[1];
  if (!recipient) throw new Error("no recipient in the age identity");
  inImage("backup", {}, { entrypoint: `sh -c "aws --endpoint-url ${MINIO} s3 mb s3://${BUCKET} || true"` });
  inImage("backup", {}, { entrypoint: `sh -c "aws --endpoint-url ${MINIO} s3 rm s3://${BUCKET} --recursive || true"` });

  log("a migrated source database holding one team thread, message and file row");
  await sql(swap(superUrl, "postgres"), [`DROP DATABASE IF EXISTS "${SOURCE_DB}" WITH (FORCE)`, `CREATE DATABASE "${SOURCE_DB}"`]);
  execFileSync(process.execPath, [require_.resolve("prisma/build/index.js"), "migrate", "deploy"], { cwd: API, env: { ...process.env, DATABASE_URL: swap(superUrl, SOURCE_DB) }, stdio: "ignore" });
  const [tenant, admin, thread, message, file] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const key = `team/${tenant}/${file}.png`;
  await sql(swap(superUrl, SOURCE_DB), [
    `ALTER ROLE clinic_os_app WITH PASSWORD '${new URL(appUrl).password}'`,
    "BEGIN",
    // The clinic and its admin as the system actor; the thread rows as that admin, whom the author guard requires.
    "SELECT set_config('app.current_actor_id', system_actor_id()::text, true)",
    `INSERT INTO tenants (id, name, slug, phone, address, locale, currency, status, settings, updated_at, country) VALUES ('${tenant}', 'Drill', 'drill-${tenant}', '+201000000001', 'Cairo', 'ar', 'EGP', 'ACTIVE', '{}', now(), 'EG')`,
    `INSERT INTO users (id, phone_e164, password_hash, full_name, status, updated_at) VALUES ('${admin}', '+201000000099', 'x', 'Admin', 'ACTIVE', now())`,
    `INSERT INTO memberships (id, user_id, tenant_id, role, status, updated_at) VALUES ('${admin}', '${admin}', '${tenant}', 'ADMIN', 'ACTIVE', now())`,
    `SELECT set_config('app.current_actor_id', '${admin}', true)`,
    `INSERT INTO team_threads (id, tenant_id, started_by) VALUES ('${thread}', '${tenant}', 'CLINIC')`,
    `INSERT INTO team_thread_messages (id, tenant_id, thread_id, side, author_user_id, body) VALUES ('${message}', '${tenant}', '${thread}', 'CLINIC', '${admin}', 'drill')`,
    `INSERT INTO team_thread_attachments (id, tenant_id, thread_id, message_id, file_name, content_type, size_bytes, storage_key, uploaded_by) VALUES ('${file}', '${tenant}', '${thread}', '${message}', 'invoice.png', 'image/png', 16392, '${key}', '${admin}')`,
    "COMMIT",
  ]);

  // The stores, as the API lays them out: random bytes, so neither archive compresses under its floor.
  const attachments = path.join(HERE, "drill-attachments");
  const team = path.join(HERE, "drill-team-messages");
  const emptyTeam = path.join(HERE, "drill-team-messages-empty");
  for (const dir of [attachments, team, emptyTeam]) rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(team, "team", tenant), { recursive: true });
  mkdirSync(attachments, { recursive: true });
  mkdirSync(emptyTeam, { recursive: true });
  writeFileSync(path.join(attachments, "orphan.bin"), randomBytes(16384));
  writeFileSync(path.join(team, key), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(16384)]));

  const backupEnv = { BACKUP_DATABASE_URL: containerUrl(swap(superUrl, SOURCE_DB)), BACKUP_AGE_RECIPIENT: recipient, BACKUP_S3_BUCKET: BUCKET, BACKUP_S3_ENDPOINT: MINIO, BACKUP_S3_REGION: "us-east-1" };
  const drillEnv = {
    BACKUP_S3_BUCKET: BUCKET, BACKUP_S3_ENDPOINT: MINIO, BACKUP_S3_REGION: "us-east-1", BACKUP_AGE_IDENTITY_FILE: "/identity/key.txt",
    DRILL_DATABASE_URL: containerUrl(swap(superUrl, "postgres")), SOURCE_DATABASE_URL: containerUrl(swap(superUrl, SOURCE_DB)), DRILL_APP_DATABASE_URL: containerUrl(swap(appUrl, "postgres")),
  };

  log("backup, then the restore drill");
  const backup = inImage("backup", backupEnv);
  process.stdout.write(backup);
  check(/team messages \d+ bytes/.test(backup), "the backup archived the team store as its own artefact");
  const drill = inImage("drill", drillEnv, { outcome: true });
  process.stdout.write(drill.output);
  check(drill.ok && new RegExp(`opened team file ${key.replace(/[/.]/g, "\\$&")} \\(16392 bytes\\)`).test(drill.output), "the drill restored the team file the database references, and opened it");

  log("breaking it: a backup that missed the team store");
  inImage("backup", {}, { entrypoint: `sh -c "aws --endpoint-url ${MINIO} s3 rm s3://${BUCKET} --recursive"` });
  inImage("backup", { ...backupEnv, TEAM_MESSAGES_STORAGE_ROOT: "/team-empty" }, { mounts: [`${emptyTeam}:/team-empty:ro`] });
  const broken = inImage("drill", drillEnv, { outcome: true });
  process.stdout.write(broken.output);
  check(!broken.ok && /absent from the team messages archive/.test(broken.output), "the drill FAILS when the backup did not carry the team store");

  await sql(swap(superUrl, "postgres"), [`DROP DATABASE IF EXISTS "${SOURCE_DB}" WITH (FORCE)`]);
  log(failures.length === 0 ? "all checks passed" : `${failures.length} check(s) failed`);
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`team-drill: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
