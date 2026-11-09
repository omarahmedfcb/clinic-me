// 2c: `node scripts/ops/timestamp-correction/propose-rulings.mjs --out <file>` on deploy day, after the API stops and the backup
// is taken (SERVER-SETUP 11b): the 2026-11-09 evidence rules on the live data. Reads only; exit 3 when some row stays unruled.
import { readFileSync, writeFileSync } from "node:fs";
import { Client, createPlanner } from "./plan.mjs";
import { disagreements, proposeRows, TABLE_CLASSES } from "./propose.mjs";

const outAt = process.argv.indexOf("--out");
if (outAt === -1) throw new Error("usage: propose-rulings.mjs --out <file>");
const OUT = process.argv[outAt + 1];

async function main() {
  const db = new Client({ connectionString: process.env.CORRECTION_DATABASE_URL });
  await db.connect();
  try {
    const planner = createPlanner(null);
    const measured = await planner.offsetFromData(db);
    if (!measured.ok) {
      process.stderr.write(`REFUSED ${measured.reason}: ${JSON.stringify(measured)}\n`);
      process.exitCode = 2;
      return;
    }
    const offsetMs = measured.offsetMs;
    const planned = await planner.plan(db, offsetMs);
    const shiftedMessages = new Set(planned.tables.find((t) => t.table === "messages")?.shiftByColumn?.created_at ?? []);
    const users = (await db.query(`SELECT u.id::text AS id, u.is_platform_admin AS operator,
        extract(epoch FROM (min(a.created_at) - u.created_at)) * 1000 AS d
        FROM users u LEFT JOIN memberships m ON m.user_id = u.id
        LEFT JOIN audit_logs a ON a.entity_id = m.id AND a.entity_type = 'memberships' AND a.action = 'CREATE'
        GROUP BY u.id`)).rows.map((r) => ({ id: r.id, isOperator: r.operator === true, membershipAuditMinusCreatedMs: r.d === null ? null : Number(r.d) }));
    const intents = (await db.query(`SELECT i.id::text AS id, i.kind::text AS kind,
        (SELECT extract(epoch FROM (a.created_at - i.created_at)) * 1000 FROM appointment_events e
           JOIN audit_logs a ON a.entity_id = e.id AND a.entity_type = 'appointment_events' AND a.action = 'CREATE'
          WHERE e.appointment_id = i.appointment_id
            AND ((i.kind::text = 'CALL_IN' AND e.to_status::text = 'IN_CONSULTATION') OR (i.kind::text = 'VISIT_DOCUMENTS' AND e.to_status::text = 'COMPLETED'))
          ORDER BY e.created_at LIMIT 1) AS d
        FROM outbound_message_intents i`)).rows.map((r) => ({ id: r.id, kind: r.kind, eventAuditMinusCreatedMs: r.d === null ? null : Number(r.d) }));
    const open = planned.tables.flatMap((t) => (t.unexplained ?? []).map((u) => ({ table: t.table, ...u })));
    const conversations = [];
    const unruledAudited = [];
    for (const u of open) {
      if (u.table !== "conversations" || u.column !== "updated_at") {
        unruledAudited.push({ table: u.table, id: u.id, column: u.column, why: `NO_RULE_FOR_${u.why}` });
        continue;
      }
      const r = (await db.query(`SELECT extract(epoch FROM c.updated_at) * 1000 AS updated,
          (SELECT m.id::text FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_id,
          (SELECT extract(epoch FROM max(m.created_at)) * 1000 FROM messages m WHERE m.conversation_id = c.id) AS last_at
          FROM conversations c WHERE c.id = $1::uuid`, [u.id])).rows[0];
      const lastStored = r.last_at === null ? null : Number(r.last_at);
      conversations.push({ id: u.id, updatedMs: Number(r.updated), lastMessageCorrectedMs: lastStored === null ? null : lastStored + (shiftedMessages.has(r.last_id) ? offsetMs : 0) });
    }
    const proposed = proposeRows({ offsetMs, users, intents, conversations });
    const committed = JSON.parse(readFileSync(new URL("./rulings-production-2026-11.json", import.meta.url), "utf8")).rows;
    const disagreeing = disagreements(proposed.rows, committed);
    const rows = proposed.rows.filter((r) => !disagreeing.some((d) => d.table === r.table && d.id === r.id && d.column === r.column));
    const unruled = [...proposed.unruled, ...unruledAudited, ...disagreeing];
    const file = {
      _comment: `Proposed ${new Date().toISOString()} by propose-rulings.mjs from the live data, with the evidence rules ruled 2026-11-09. Rows listed in "unruled" have no ruling, so measure stops on them.`,
      measured,
      tables: TABLE_CLASSES,
      rows,
      unruled,
    };
    writeFileSync(OUT, `${JSON.stringify(file, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ out: OUT, rows: rows.length, keep: rows.filter((r) => r.decision === "keep").length, shift: rows.filter((r) => r.decision === "shift").length, disagreeWithCommitted: disagreeing.length, unruled: unruled.length }, null, 2)}\n`);
    if (unruled.length > 0) process.exitCode = 3;
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  process.stderr.write(`FAILED ${error.stack ?? error}\n`);
  process.exitCode = 1;
});
