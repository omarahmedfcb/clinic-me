// 2c: `node scripts/ops/timestamp-correction/correct-timestamps.mjs measure|apply|verify`, as superuser with the API
// stopped, before migrate deploy (SERVER-SETUP 11b). apply refuses unless measure would pass, and runs at most once.
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { API, Client, createPlanner, ident } from "./plan.mjs";

const ENSURE_TABLE = readFileSync(path.join(API, "prisma", "migrations", "20261109074500_timestamp_corrections", "migration.sql"), "utf8");
const rulingsAt = process.argv.indexOf("--rulings");
const planner = createPlanner(rulingsAt === -1 ? null : process.argv[rulingsAt + 1]);

async function apply(db, measured, planned) {
  const runId = randomUUID();
  const interval = `${measured.offsetMs} * interval '1 millisecond'`;
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL session_replication_role = replica");
    await db.query(ENSURE_TABLE);
    await db.query(`INSERT INTO timestamp_corrections (run_id, kind, offset_seconds) VALUES ($1, 'RUN', $2)`, [runId, measured.offsetMs / 1000]);
    const exclusion = (await db.query(`SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'appointments'::regclass AND contype = 'x'`)).rows;
    for (const x of exclusion) await db.query(`ALTER TABLE appointments DROP CONSTRAINT ${ident(x.conname)}`);
    const record = (table, column, n) => db.query(`INSERT INTO timestamp_corrections (run_id, kind, table_name, column_name, rows_shifted, offset_seconds) VALUES ($1, 'SHIFTED', $2, $3, $4, $5)`, [runId, table, column, n, measured.offsetMs / 1000]);
    for (const t of planned.tables) {
      const whole = t.wholeColumns ?? [];
      const sets = Object.entries(t.shiftByColumn ?? {}).filter(([, ids]) => ids.length > 0);
      const clauses = [
        ...whole.map((c) => `${ident(c)} = ${ident(c)} + ${interval}`),
        ...sets.map(([c], i) => `${ident(c)} = CASE WHEN id = ANY($${i + 1}::uuid[]) THEN ${ident(c)} + ${interval} ELSE ${ident(c)} END`),
      ];
      if (clauses.length === 0) continue;
      await db.query(`UPDATE ${ident(t.table)} SET ${clauses.join(", ")}`, sets.map(([, ids]) => ids));
      for (const c of whole) await record(t.table, c, t.counts[c]);
      for (const [c, ids] of sets) await record(t.table, c, ids.length);
    }
    for (const x of exclusion) await db.query(`ALTER TABLE appointments ADD CONSTRAINT ${ident(x.conname)} ${x.def}`);
    await db.query(`INSERT INTO timestamp_corrections (run_id, kind, rows_shifted, offset_seconds) VALUES ($1, 'RECEIPTS_LEFT', $2, $3)`, [runId, planned.receiptsLeft, measured.offsetMs / 1000]);
    await db.query("COMMIT");
    return runId;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  const mode = process.argv[2];
  if (!["measure", "apply", "verify"].includes(mode)) throw new Error("usage: correct-timestamps.mjs measure|apply|verify [--rulings file]");
  const db = new Client({ connectionString: process.env.CORRECTION_DATABASE_URL });
  await db.connect();
  try {
    const ran = (await db.query(`SELECT to_regclass('public.timestamp_corrections') IS NOT NULL AS t`)).rows[0].t
      && (await db.query(`SELECT count(*)::int AS n FROM timestamp_corrections WHERE kind = 'RUN'`)).rows[0].n > 0;
    const measured = await planner.offsetFromData(db);
    if (mode === "verify") return print({ mode, alreadyRan: ran, measured, bands: await planner.bands(db, measured.offsetMs ?? 8 * 3_600_000) });
    if (ran) return refuse("ALREADY_RAN: timestamp_corrections holds a RUN row; this correction runs once.", 4);
    if (!measured.ok) return refuse(`${measured.reason}: ${JSON.stringify(measured)}`, 2);
    const planned = await planner.plan(db, measured.offsetMs);
    const paymentIds = planned.tables.find((t) => t.table === "payments")?.shiftByColumn?.paid_at ?? [];
    planned.receiptsLeft = await planner.receiptsThatWouldChange(db, paymentIds, measured.offsetMs);
    const unexplained = planned.tables.reduce((n, t) => n + (t.unexplained?.length ?? 0), 0);
    const summary = {
      mode, rulingsSha256: planner.sha256, rowRulingsUsed: planner.usedCount(), measured, receiptsThatWouldChangeDay: planned.receiptsLeft, unexplainedRows: unexplained, refusedTables: planned.refusedTables,
      tables: planned.tables.map((t) => t.audited
        ? { table: t.table, rows: t.rows, shifted: Object.fromEntries(Object.entries(t.shiftByColumn).map(([c, ids]) => [c, ids.length])), unexplained: t.unexplained.slice(0, 20) }
        : { table: t.table, wholeColumns: t.wholeColumns, perRowShifted: Object.fromEntries(Object.entries(t.shiftByColumn).map(([c, ids]) => [c, ids.length])), counts: t.counts }),
      bandsBefore: await planner.bands(db, measured.offsetMs),
    };
    const blocked = unexplained > 0 || planned.refusedTables.length > 0;
    if (mode === "measure" || blocked) {
      print({ ...summary, wouldApply: !blocked });
      if (blocked) process.exitCode = 3;
      return;
    }
    const runId = await apply(db, measured, planned);
    print({ ...summary, applied: runId, bandsAfter: await planner.bands(db, measured.offsetMs) });
  } finally {
    await db.end();
  }
}

const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const refuse = (message, code) => {
  process.stderr.write(`REFUSED ${message}\n`);
  process.exitCode = code;
};

main().catch((error) => {
  process.stderr.write(`FAILED ${error.stack ?? error}\n`);
  process.exitCode = 1;
});
