// 2c: reading the database and deciding what to shift, shared by correct-timestamps.mjs and propose-rulings.mjs. Reads only;
// createPlanner(rulingsPath) carries the column classes and the row rulings one run uses.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import path from "node:path";
import { applyRowRulings, decideAuditedRow, decideUnauditedTable, inChainOrder, measureOffset, TOLERANCE_MS } from "./decide.mjs";

const HERE = import.meta.dirname;
export const API = path.resolve(HERE, "..", "..", "..", "apps", "api");
export const { Client } = createRequire(path.join(API, "package.json"))("pg");
export const ident = (name) => `"${name.replaceAll('"', '""')}"`;

export function createPlanner(rulingsPath = null) {
  const writers = JSON.parse(readFileSync(path.join(HERE, "unaudited-writers.json"), "utf8"));
  const rowRulings = new Map();
  let sha256 = null;
  if (rulingsPath !== null) {
    const text = readFileSync(rulingsPath, "utf8");
    sha256 = createHash("sha256").update(text).digest("hex");
    const rulings = JSON.parse(text);
    for (const [table, classes] of Object.entries(rulings.tables ?? {})) writers.tables[table] = { ...(writers.tables[table] ?? {}), ...classes };
    for (const r of rulings.rows ?? []) {
      if (!["keep", "shift"].includes(r.decision)) throw new Error(`row ruling ${r.table} ${r.id} ${r.column}: decision must be keep or shift`);
      rowRulings.set(`${r.table}|${r.id}|${r.column}`, r.decision);
    }
  }
  const used = new Set();
  const rulingsFor = (table) => {
    const map = new Map();
    for (const [key, decision] of rowRulings) if (key.startsWith(`${table}|`)) map.set(key.slice(table.length + 1), decision);
    return map;
  };
  const markUsed = (table, items) => { for (const { id, column } of items) used.add(`${table}|${id}|${column}`); };

  async function catalogue(db) {
    const columns = new Map();
    for (const row of (await db.query(`SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type = 'timestamp with time zone' ORDER BY 1, 2`)).rows) {
      if (writers.neverCorrected.includes(row.table_name)) continue;
      columns.set(row.table_name, [...(columns.get(row.table_name) ?? []), row.column_name]);
    }
    const audited = new Set((await db.query(`SELECT DISTINCT event_object_table AS t FROM information_schema.triggers
        WHERE action_statement ILIKE '%audit_row_change%' OR action_statement ILIKE '%audit_platform_row_change%'`)).rows.map((r) => r.t));
    return { columns, audited };
  }

  async function offsetFromData(db) {
    const { columns, audited } = await catalogue(db);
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
            FROM audit_logs WHERE entity_type = $1 ORDER BY audit_logs.entity_id, audit_logs.created_at, audit_logs.id`, [table])).rows;
        const byRow = new Map();
        for (const a of audits) byRow.set(a.id, [...(byRow.get(a.id) ?? []), { atMs: Number(a.at), previous: a.previous_state, next: a.new_state }]);
        const shiftByColumn = Object.fromEntries(cols.map((c) => [c, []]));
        const open = [];
        for (const row of current) {
          const decided = decideAuditedRow(row.j, inChainOrder(byRow.get(row.id) ?? []), cols, offsetMs);
          for (const c of decided.shift) shiftByColumn[c].push(row.id);
          for (const u of decided.unexplained) open.push({ id: row.id, ...u });
        }
        const ruled = applyRowRulings(open, rulingsFor(table));
        markUsed(table, [...ruled.shift, ...ruled.keep]);
        for (const { id, column } of ruled.shift) shiftByColumn[column].push(id);
        const unexplained = open.filter((u) => ruled.missing.some((m) => m.id === u.id && m.column === u.column));
        tables.push({ table, audited: true, rows: current.length, shiftByColumn, unexplained });
        continue;
      }
      const classes = writers.tables[table];
      const counts = {};
      for (const c of cols) counts[c] = Number((await db.query(`SELECT count(${ident(c)})::int AS n FROM ${ident(table)}`)).rows[0].n);
      if (classes === undefined) {
        if (Object.values(counts).some((n) => n > 0)) refusedTables.push({ table, why: "NOT_IN_UNAUDITED_WRITERS", counts });
        continue;
      }
      const decided = decideUnauditedTable(classes, counts);
      if (decided.refused.length > 0) refusedTables.push({ table, why: "UNWRITTEN_OR_UNLISTED_WITH_VALUES", columns: decided.refused });
      const shiftByColumn = {};
      for (const c of decided.perRow) {
        const values = (await db.query(`SELECT id::text AS id FROM ${ident(table)} WHERE ${ident(c)} IS NOT NULL`)).rows.map((r) => ({ id: r.id, column: c }));
        const ruled = applyRowRulings(values, rulingsFor(table));
        markUsed(table, [...ruled.shift, ...ruled.keep]);
        if (ruled.missing.length > 0) refusedTables.push({ table, why: "MIXED_WITHOUT_ROW_RULING", column: c, missing: ruled.missing.length });
        shiftByColumn[c] = ruled.shift.map((s) => s.id);
      }
      tables.push({ table, audited: false, wholeColumns: decided.shift, shiftByColumn, counts });
    }
    const stale = [...rowRulings.keys()].filter((k) => !used.has(k));
    if (stale.length > 0) refusedTables.push({ table: "(rulings file)", why: "STALE_ROW_RULINGS", rows: stale.slice(0, 20), count: stale.length });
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

  return { sha256, usedCount: () => used.size, offsetFromData, plan, bands, receiptsThatWouldChange };
}
