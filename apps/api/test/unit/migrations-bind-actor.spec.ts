import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Every data write a migration makes on an audited table binds the system actor first.
 *
 * Found by the second release rehearsal (2026-11-21): `migrate deploy` stopped on production's data because
 * 20261118101500_consent_source updated `consents` with no actor bound, and the audit trigger refuses that. Development and CI
 * never saw it: their tables were empty when the migration ran, so the trigger never fired. 20261120170900 had the same gap.
 * The scan replays the migrations in order, tracking which tables carry their audit trigger at each point (named triggers and
 * the FOREACH loops), and flags an INSERT, UPDATE or DELETE on such a table that comes before any
 * `set_config('app.current_actor_id', system_actor_id() …)` in its file. Function bodies run later, at call time, and are skipped.
 */
const MIGRATIONS = path.resolve(__dirname, "..", "..", "prisma", "migrations");
const BIND = /set_config\(\s*'app\.current_actor_id'\s*,\s*system_actor_id\(\)/gi;

interface Flag { migration: string; statement: string }

export function unboundWrites(files: { name: string; sql: string }[]): { flags: Flag[]; audited: Set<string> } {
  const audited = new Set<string>();
  const flags: Flag[] = [];
  for (const { name, sql: raw } of files) {
    const sql = raw.replace(/--[^\n]*/g, "").replace(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION[\s\S]*?(\$[A-Za-z_]*\$)[\s\S]*?\2/gi, " ");
    const events: { at: number; kind: "audit" | "write" | "bind"; table?: string; verb?: string }[] = [];
    for (const m of sql.matchAll(/CREATE\s+TRIGGER\s+"?(\w+?)_audit"?\b/gi)) events.push({ at: m.index, kind: "audit", table: m[1] });
    for (const m of sql.matchAll(/ARRAY\s*\[([^\]]*)\]/gi)) {
      if (!/\|\|\s*'_audit'/.test(sql.slice(m.index, m.index + 2500))) continue;
      for (const t of (m[1] ?? "").matchAll(/'(\w+)'/g)) events.push({ at: m.index, kind: "audit", table: t[1] });
    }
    for (const m of sql.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?"?(?:public"?\."?)?(\w+)"?/gi)) {
      events.push({ at: m.index, kind: "write", table: m[2], verb: (m[1] ?? "").split(/\s/)[0]?.toUpperCase() });
    }
    for (const m of sql.matchAll(BIND)) events.push({ at: m.index, kind: "bind" });
    events.sort((a, b) => a.at - b.at);
    let bound = false;
    for (const event of events) {
      if (event.kind === "bind") bound = true;
      else if (event.kind === "audit") audited.add(event.table ?? "");
      else if (audited.has(event.table ?? "") && !bound) flags.push({ migration: name, statement: `${event.verb} ${event.table}` });
    }
  }
  return { flags, audited };
}

const migrations = () =>
  readdirSync(MIGRATIONS).filter((name) => existsSync(path.join(MIGRATIONS, name, "migration.sql"))).sort()
    .map((name) => ({ name, sql: readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8") }));

describe("migrations bind the system actor before writing to an audited table", () => {
  test("no migration writes to an audited table with no actor bound", () => {
    expect(unboundWrites(migrations()).flags.map((flag) => `${flag.migration}: ${flag.statement}`)).toEqual([]);
  });

  test("the scan sees the audit triggers, so an empty result is not an empty scan", () => {
    const { audited } = unboundWrites(migrations());
    expect(audited.size).toBeGreaterThan(80);
    expect([...audited]).toEqual(expect.arrayContaining(["patients", "consents", "appointments", "visits"]));
  });

  test("it flags an unbound write after the trigger, and accepts a bound one and one before the trigger", () => {
    const files = [
      { name: "a_trigger", sql: "CREATE TRIGGER widgets_audit AFTER UPDATE ON widgets FOR EACH ROW EXECUTE FUNCTION audit_row_change();" },
      { name: "b_unbound", sql: "UPDATE widgets SET x = 1;" },
      { name: "c_bound", sql: "SELECT set_config('app.current_actor_id', system_actor_id()::text, false);\nUPDATE widgets SET x = 2;" },
      { name: "d_function", sql: "CREATE FUNCTION f() RETURNS trigger AS $$ BEGIN UPDATE widgets SET x = 3; RETURN NEW; END $$ LANGUAGE plpgsql;" },
    ];
    expect(unboundWrites([{ name: "0_before", sql: "UPDATE widgets SET x = 0;" }, ...files]).flags).toEqual([{ migration: "b_unbound", statement: "UPDATE widgets" }]);
  });
});
