// STRICT_BRANCH_FILL=1 makes the interim fill raise on any row naming no branch, as if branches step 4b
// stage 5 had removed it; any other run restores the migrated definition, so the mode cannot leak.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "pg";

const MARKER = "STRICT_BRANCH_FILL";

const STUB = `
CREATE OR REPLACE FUNCTION interim_sole_branch(p_tenant_id uuid, p_table text) RETURNS uuid
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '${MARKER}: a % row named no branch, and nothing could derive one', p_table;
END;
$$;`;

/** The definition `20261027100000_branches` migrated, read from the migration rather than copied. */
function migratedDefinition(apiRoot: string): string {
  const sql = readFileSync(path.join(apiRoot, "prisma", "migrations", "20261027100000_branches", "migration.sql"), "utf8");
  const start = sql.indexOf("CREATE FUNCTION interim_sole_branch(");
  const end = sql.indexOf("$$;", sql.indexOf("$$", start) + 2) + 3;
  if (start === -1 || end < start) throw new Error("interim_sole_branch() not found in the branches migration");
  return sql.slice(start, end).replace("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION");
}

export async function applyBranchFillMode(superuser: Client, apiRoot: string, strict: boolean): Promise<void> {
  const found = await superuser.query<{ prosrc: string }>("SELECT prosrc FROM pg_proc WHERE proname = 'interim_sole_branch'");
  const installed = found.rows[0];
  if (installed === undefined) return;
  if (strict) {
    await superuser.query(STUB);
    return;
  }
  if (installed.prosrc.includes(MARKER)) await superuser.query(migratedDefinition(apiRoot));
}
