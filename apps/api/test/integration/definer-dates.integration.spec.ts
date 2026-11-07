// Ruled 2026-11-07: the app role executes no definer function that returns another clinic's dates. Every SECURITY DEFINER
// function it may call that returns a date or a time is listed here with how it scopes its caller; a new one fails until it is.
import { Client } from "pg";

/** Each one, and why a caller cannot read another clinic's dates through it. */
const REVIEWED: Record<string, string> = {
  "subscription_end_for_admin(p_user_id uuid, p_membership_id uuid)": "the caller's own ACTIVE ADMIN or OWNER membership, matched on both ids (#254)",
  "subscription_ranges_for_worker()": "refuses any actor but the system actor (#252)",
  "resolve_bot_credential(p_credential_id uuid)": "the bot's sign-in: one credential by its id, whose secret the API then checks; never a clinic's id",
  "note_bot_credential_use(p_credential_id uuid, p_at timestamp with time zone)": "writes and returns the last use of the credential just verified",
  "resolve_visit_document_link(p_token_hash text)": "one link by the hash of its secret token (the public visit documents)",
  "read_orphaned_audit_logs(p_limit integer)": "its body refuses any actor that is not an active platform admin",
  "resolve_live_support_session(p_session uuid, p_operator uuid, p_membership uuid, p_margin_seconds integer)": "its body refuses any actor that is not an active platform admin",
};

const PLATFORM = /^platform_/;

describe("no definer function hands the app role another clinic's dates", () => {
  test("every executable SECURITY DEFINER function returning a date or a time is reviewed, or operator-only by its name", async () => {
    const client = new Client({ connectionString: process.env["DATABASE_URL"] ?? "" });
    await client.connect();
    try {
      const rows = (await client.query<{ signature: string; result: string; operatorOnly: boolean }>(`
        SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS signature, pg_get_function_result(p.oid) AS result,
               p.prosrc ~ 'is_platform_admin' AS "operatorOnly"
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.prosecdef AND has_function_privilege('clinic_os_app', p.oid, 'EXECUTE')
           AND pg_get_function_result(p.oid) ~* '\\m(date|timestamp|timestamptz|time)\\M'`)).rows;
      expect(rows.length).toBeGreaterThan(0);
      // A platform_* function counts only if its own body checks for an active platform admin (D16), not by its name.
      const unreviewed = rows
        .filter((row) => !(PLATFORM.test(row.signature) && row.operatorOnly) && !(row.signature in REVIEWED))
        .map((row) => `${row.signature} -> ${row.result}`);
      expect(unreviewed).toEqual([]);
    } finally {
      await client.end();
    }
  });
});
