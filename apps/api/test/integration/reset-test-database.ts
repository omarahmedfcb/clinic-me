// Ruled 2026-12-02: every integration run starts from an empty clinic_os_test, because D5's append-only rows pin every user
// and tenant a spec creates (23,437 users had piled up). Only that database is ever reset; any other name is refused unread.
export const TEST_DATABASE = "clinic_os_test";
/** Dropped and rebuilt by scripts/rls-ownership-drill.mjs before each run, as a non-superuser owner: counted, never truncated. */
export const REBUILT_DATABASE = "clinic_os_rls_ownership";
const ACCEPTED = new Set([TEST_DATABASE, REBUILT_DATABASE]);
/** The users migrations insert (the system actor, the platform reader): the reset keeps them, and refuses if they are gone. */
export const RESERVED_USERS = ["019b76da-a800-7000-8000-000000000001", "019b76da-a800-7000-8000-000000000002"] as const;

export interface Queryable {
  query<Row extends Record<string, unknown>>(sql: string): Promise<{ rows: Row[] }>;
}
export interface Counts { users: number; tenants: number }
export interface ResetResult { before: Counts; after: Counts; kept: number }

const RESERVED_LIST = RESERVED_USERS.map((id) => `'${id}'`).join(", ");

async function counts(client: Queryable): Promise<Counts> {
  const { rows } = await client.query<{ users: string; tenants: string }>(
    "SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM tenants) AS tenants",
  );
  return { users: Number(rows[0]?.users), tenants: Number(rows[0]?.tenants) };
}

/** Checks the URL's database name before any connection is made: a second, independent refusal. */
export function assertTestDatabaseUrl(url: string): void {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!ACCEPTED.has(name)) throw new Error(`Refusing to reset "${name}": only ${TEST_DATABASE} is ever reset.`);
}

/**
 * TRUNCATE ... CASCADE, in one transaction: row triggers (D5's append-only guards) do not fire on it, and the other reference
 * data (foods, specialty templates) has no FK to either table. The reserved users are copied aside and put back unchanged.
 */
export async function resetTestDatabase(client: Queryable): Promise<ResetResult> {
  const { rows } = await client.query<{ name: string }>("SELECT current_database() AS name");
  const name = rows[0]?.name;
  if (name === undefined || !ACCEPTED.has(name)) throw new Error(`Refusing to reset "${String(name)}": only ${TEST_DATABASE} is ever reset.`);
  const before = await counts(client);
  if (name === REBUILT_DATABASE) return { before, after: before, kept: RESERVED_USERS.length };
  const reserved = await client.query<{ n: string }>(`SELECT count(*) AS n FROM users WHERE id IN (${RESERVED_LIST})`);
  if (Number(reserved.rows[0]?.n) !== RESERVED_USERS.length) {
    throw new Error(`${TEST_DATABASE} is missing its reserved users; drop and recreate it, and the next run's migrate deploy restores them.`);
  }
  await client.query("BEGIN");
  try {
    await client.query(`CREATE TEMP TABLE kept_users ON COMMIT DROP AS SELECT * FROM users WHERE id IN (${RESERVED_LIST})`);
    await client.query("TRUNCATE users, tenants CASCADE");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("INSERT INTO users SELECT * FROM kept_users");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  const after = await counts(client);
  if (after.users !== RESERVED_USERS.length || after.tenants !== 0) {
    throw new Error(`${TEST_DATABASE} holds ${after.users} users and ${after.tenants} tenants after the reset.`);
  }
  return { before, after, kept: RESERVED_USERS.length };
}
