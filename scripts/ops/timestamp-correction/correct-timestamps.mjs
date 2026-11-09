// 2c: `node scripts/ops/timestamp-correction/correct-timestamps.mjs measure|apply|verify`, as superuser with the API
// stopped, before migrate deploy (SERVER-SETUP 11b). apply refuses unless measure would pass, and runs at most once.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { decideAuditedRow, decideUnauditedTable, measureOffset, TOLERANCE_MS } from "./decide.mjs";

const HERE = import.meta.dirname;
const API = path.resolve(HERE, "..", "..", "..", "apps", "api");
const { Client } = createRequire(path.join(API, "package.json"))("pg");
const WRITERS = JSON.parse(readFileSync(path.join(HERE, "unaudited-writers.json"), "utf8"));
const rulingsAt = process.argv.indexOf("--rulings");
if (rulingsAt !== -1) {
  const rulings = JSON.parse(readFileSync(process.argv[rulingsAt + 1], "utf8"));
  for (const [table, classes] of Object.entries(rulings.tables ?? {})) WRITERS.tables[table] = { ...(WRITERS.tables[table] ?? {}), ...classes };
}
const ENSURE_TABLE = readFileSync(path.join(API, "prisma", "migrations", "20261109074500_timestamp_corrections", "migration.sql"), "utf8");
const ident = (name) => `"${name.replaceAll('"', '""')}"`;

async function catalogue(db) {
  const columns = new Map();
  for (const row of (await db.query(`SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type = 'timestamp with time zone' ORDER BY 1, 2`)).rows) {
    if (WRITERS.neverCorrected.includes(row.table_name)) continue;
    columns.set(row.table_name, [...(columns.get(row.table_name) ?? []), row.column_name]);
  }
  const audited = new Set((await db.query(`SELECT DISTINCT event_object_table AS t FROM information_schema.triggers
      WHERE action_statement ILIKE '%audit_row_change%' OR action_statement ILIKE '%audit_platform_row_change%'`)).rows.map((r) => r.t));
  return { columns, audited };
}

async function offsetFromData(db, columns, audited) {
  const deltas = [];
  for (const [table, cols] of columns) {
    if (!audited.has(table) || !cols.includes("created_at")) continue;
    const { rows } = await db.query(`SELECT extract(epoch FROM (a.created_at - t.created_at)) * 1000 AS d
        FROM audit_logs a JOIN ${ident(table)} t ON t.id = a.entity_id WHERE a.entity_type = $1 AND a.action = 'CREATE'`, [table]);
    for (const r of rows) deltas.push(Number(r.d));
  }
  return measureOffset(deltas);
}

async function plan(db, offsetMs) {
  const { columns, audited } = await catalogue(db);
  const tables = [];
  const refusedTables = [];
  for (const [table, cols] of columns) {
    if (audited.has(table)) {
      const current = (await db.query(`SELECT id::text AS id, to_jsonb(t) AS j FROM ${ident(table)} t`)).rows;
      const audits = (await db.query(`SELECT entity_id::text AS id, extract(epoch FROM created_at) * 1000 AS at, previous_state, new_state
          FROM audit_logs WHERE entity_type = $1 ORDER BY entity_id, created_at, id`, [table])).rows;
      const byRow = new Map();
      for (const a of audits) byRow.set(a.id, [...(byRow.get(a.id) ?? []), { atMs: Number(a.at), previous: a.previous_state, next: a.new_state }]);
      const shiftByColumn = Object.fromEntries(cols.map((c) => [c, []]));
      const unexplained = [];
      for (const row of current) {
        const decided = decideAuditedRow(row.j, byRow.get(row.id) ?? [], cols, offsetMs);
        for (const c of decided.shift) shiftByColumn[c].push(row.id);
        for (const u of decided.unexplained) unexplained.push({ id: row.id, ...u });
      }
      tables.push({ table, audited: true, rows: current.length, shiftByColumn, unexplained });
      continue;
    }
    const classes = WRITERS.tables[table];
    const counts = {};
    for (const c of cols) counts[c] = Number((await db.query(`SELECT count(${ident(c)})::int AS n FROM ${ident(table)}`)).rows[0].n);
    if (classes === undefined) {
      if (Object.values(counts).some((n) => n > 0)) refusedTables.push({ table, why: "NOT_IN_UNAUDITED_WRITERS", counts });
      continue;
    }
    const decided = decideUnauditedTable(classes, counts);
    if (decided.refused.length > 0) refusedTables.push({ table, why: "MIXED_OR_UNWRITTEN_WITH_VALUES", columns: decided.refused });
    tables.push({ table, audited: false, wholeColumns: decided.shift, counts });
  }
  return { tables, refusedTables };
}

async function bands(db, offsetMs) {
  const { columns, audited } = await catalogue(db);
  const out = {};
  for (const [table, cols] of columns) {
    if (!audited.has(table) || !cols.includes("created_at")) continue;
    const r = (await db.query(`SELECT
        count(*) FILTER (WHERE abs(extract(epoch FROM (a.created_at - t.created_at)) * 1000 - $2) <= $3)::int AS shifted,
        count(*) FILTER (WHERE abs(extract(epoch FROM (a.created_at - t.created_at)) * 1000) <= $3)::int AS true_rows,
        count(*)::int AS total
        FROM audit_logs a JOIN ${ident(table)} t ON t.id = a.entity_id WHERE a.entity_type = $1 AND a.action = 'CREATE'`, [table, offsetMs, TOLERANCE_MS])).rows[0];
    out[table] = { ...r, other: r.total - r.shifted - r.true_rows };
  }
  return out;
}

async function receiptsThatWouldChange(db, paymentIdsShifted, offsetMs) {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM payments p JOIN tenants t ON t.id = p.tenant_id
      WHERE p.paid_at IS NOT NULL AND p.receipt_date <> ((p.paid_at + CASE WHEN p.id = ANY($1::uuid[]) THEN $2 * interval '1 millisecond' ELSE interval '0' END) AT TIME ZONE t.timezone)::date`,
    [paymentIdsShifted, offsetMs]);
  return rows[0].n;
}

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
    for (const t of planned.tables) {
      if (t.audited) {
        const sets = Object.entries(t.shiftByColumn).filter(([, ids]) => ids.length > 0);
        if (sets.length === 0) continue;
        const all = [...new Set(sets.flatMap(([, ids]) => ids))];
        const clauses = sets.map(([c], i) => `${ident(c)} = CASE WHEN id = ANY($${i + 2}::uuid[]) THEN ${ident(c)} + ${interval} ELSE ${ident(c)} END`);
        await db.query(`UPDATE ${ident(t.table)} SET ${clauses.join(", ")} WHERE id = ANY($1::uuid[])`, [all, ...sets.map(([, ids]) => ids)]);
        for (const [c, ids] of sets) await db.query(`INSERT INTO timestamp_corrections (run_id, kind, table_name, column_name, rows_shifted, offset_seconds) VALUES ($1, 'SHIFTED', $2, $3, $4, $5)`, [runId, t.table, c, ids.length, measured.offsetMs / 1000]);
      } else if (t.wholeColumns.length > 0) {
        await db.query(`UPDATE ${ident(t.table)} SET ${t.wholeColumns.map((c) => `${ident(c)} = ${ident(c)} + ${interval}`).join(", ")}`);
        for (const c of t.wholeColumns) await db.query(`INSERT INTO timestamp_corrections (run_id, kind, table_name, column_name, rows_shifted, offset_seconds) VALUES ($1, 'SHIFTED', $2, $3, $4, $5)`, [runId, t.table, c, t.counts[c], measured.offsetMs / 1000]);
      }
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
  if (!["measure", "apply", "verify"].includes(mode)) throw new Error("usage: correct-timestamps.mjs measure|apply|verify");
  const db = new Client({ connectionString: process.env.CORRECTION_DATABASE_URL });
  await db.connect();
  try {
    const ran = (await db.query(`SELECT to_regclass('public.timestamp_corrections') IS NOT NULL AS t`)).rows[0].t
      && (await db.query(`SELECT count(*)::int AS n FROM timestamp_corrections WHERE kind = 'RUN'`)).rows[0].n > 0;
    const { columns, audited } = await catalogue(db);
    const measured = await offsetFromData(db, columns, audited);
    if (mode === "verify") return print({ mode, alreadyRan: ran, measured, bands: await bands(db, measured.offsetMs ?? 8 * 3_600_000) });
    if (ran) return refuse("ALREADY_RAN: timestamp_corrections holds a RUN row; this correction runs once.", 4);
    if (!measured.ok) return refuse(`${measured.reason}: ${JSON.stringify(measured)}`, 2);
    const planned = await plan(db, measured.offsetMs);
    const paymentIds = planned.tables.find((t) => t.table === "payments")?.shiftByColumn?.paid_at ?? [];
    planned.receiptsLeft = await receiptsThatWouldChange(db, paymentIds, measured.offsetMs);
    const unexplained = planned.tables.reduce((n, t) => n + (t.unexplained?.length ?? 0), 0);
    const summary = {
      mode, measured, receiptsThatWouldChangeDay: planned.receiptsLeft, unexplainedRows: unexplained, refusedTables: planned.refusedTables,
      tables: planned.tables.map((t) => t.audited
        ? { table: t.table, rows: t.rows, shifted: Object.fromEntries(Object.entries(t.shiftByColumn).map(([c, ids]) => [c, ids.length])), unexplained: t.unexplained.slice(0, 20) }
        : { table: t.table, wholeColumns: t.wholeColumns, counts: t.counts }),
      bandsBefore: await bands(db, measured.offsetMs),
    };
    const blocked = unexplained > 0 || planned.refusedTables.length > 0;
    if (mode === "measure" || blocked) {
      print({ ...summary, wouldApply: !blocked });
      if (blocked) process.exitCode = 3;
      return;
    }
    const runId = await apply(db, measured, planned);
    print({ ...summary, applied: runId, bandsAfter: await bands(db, measured.offsetMs) });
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
