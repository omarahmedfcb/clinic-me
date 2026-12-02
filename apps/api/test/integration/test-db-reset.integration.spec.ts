// The guard on the run's starting point (2026-12-02): globalSetup emptied clinic_os_test before any spec ran, so leftover
// users and tenants from earlier runs can neither collide with this run's fixtures nor slow its cross-clinic reads.
import { Client } from "pg";
import { RESERVED_USERS, type ResetResult } from "./reset-test-database.ts";

describe("clinic_os_test at the start of this run", () => {
  test("globalSetup reset it: no tenants, and no users but the reserved ones, when the specs began", () => {
    const reported = process.env["TEST_DB_RESET"];
    expect(reported).toBeDefined();
    const reset = JSON.parse(String(reported)) as ResetResult;
    expect(reset.after).toEqual({ users: RESERVED_USERS.length, tenants: 0 });
  });

  test("the reserved users the migrations insert survived it, unchanged", async () => {
    const client = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await client.connect();
    try {
      const { rows } = await client.query<{ id: string; password_hash: string }>(
        "SELECT id, password_hash FROM users WHERE id = ANY($1) ORDER BY id", [[...RESERVED_USERS]]);
      expect(rows.map((row) => row.id)).toEqual([...RESERVED_USERS]);
      expect(rows.every((row) => row.password_hash.startsWith("no-login"))).toBe(true);
    } finally {
      await client.end();
    }
  });
});
