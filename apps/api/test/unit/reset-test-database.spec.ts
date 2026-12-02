// The integration run's reset (test/integration/reset-test-database.ts) refuses every database but clinic_os_test, by its
// URL before connecting and by current_database() after, sends no TRUNCATE to anything else, and keeps the reserved users.
import { assertTestDatabaseUrl, RESERVED_USERS, resetTestDatabase, type Queryable } from "../integration/reset-test-database.ts";

function fakeDatabase(name: string, reserved: number = RESERVED_USERS.length): Queryable & { sent: string[] } {
  const sent: string[] = [];
  let emptied = false;
  let restored = false;
  return {
    sent,
    async query<Row extends Record<string, unknown>>(sql: string) {
      sent.push(sql);
      if (sql.includes("current_database")) return { rows: [{ name } as unknown as Row] };
      if (sql.includes("AS n FROM users")) return { rows: [{ n: String(reserved) } as unknown as Row] };
      if (sql.startsWith("TRUNCATE")) emptied = true;
      if (sql.startsWith("INSERT INTO users SELECT * FROM kept_users")) restored = true;
      const users = !emptied ? "25237" : restored ? String(reserved) : "0";
      return { rows: [{ users, tenants: emptied ? "0" : "11500" } as unknown as Row] };
    },
  };
}

describe("the integration run's reset of clinic_os_test", () => {
  test.each(["clinic_os_review", "clinic_os_dev", "clinic_os", "postgres", "clinic_os_test_copy"])(
    "refuses %s by its live name and sends it no TRUNCATE",
    async (name) => {
      const database = fakeDatabase(name);
      await expect(resetTestDatabase(database)).rejects.toThrow(/Refusing to reset/);
      expect(database.sent.some((sql) => sql.startsWith("TRUNCATE"))).toBe(false);
    },
  );

  test.each(["clinic_os_review", "clinic_os_dev", "clinic_os_test_copy"])("refuses a URL naming %s before connecting", (name) => {
    expect(() => assertTestDatabaseUrl(`postgresql://u:p@localhost:5432/${name}?schema=public`)).toThrow(/Refusing to reset/);
  });

  test("empties clinic_os_test but for the reserved users, and reports the counts before and after", async () => {
    const database = fakeDatabase("clinic_os_test");
    assertTestDatabaseUrl("postgresql://u:p@localhost:5432/clinic_os_test?schema=public");
    await expect(resetTestDatabase(database)).resolves.toEqual({
      before: { users: 25237, tenants: 11500 }, after: { users: RESERVED_USERS.length, tenants: 0 }, kept: RESERVED_USERS.length,
    });
    const truncate = database.sent.indexOf("TRUNCATE users, tenants CASCADE");
    expect(database.sent.findIndex((sql) => sql.includes("CREATE TEMP TABLE kept_users"))).toBeLessThan(truncate);
    expect(database.sent.indexOf("INSERT INTO users SELECT * FROM kept_users")).toBeGreaterThan(truncate);
  });

  test("the RLS ownership drill's database, rebuilt by the drill before every run, is counted and never truncated", async () => {
    // CI's rls-ownership job on #336: the drill runs this suite against clinic_os_rls_ownership as a non-superuser owner.
    const database = fakeDatabase("clinic_os_rls_ownership");
    assertTestDatabaseUrl("postgresql://u:p@localhost:5432/clinic_os_rls_ownership?schema=public");
    const result = await resetTestDatabase(database);
    expect(result.before).toEqual(result.after);
    expect(database.sent.some((sql) => sql.startsWith("TRUNCATE") || sql.includes("session_replication_role"))).toBe(false);
  });

  test("refuses to reset a clinic_os_test whose reserved users are already gone, and truncates nothing", async () => {
    const database = fakeDatabase("clinic_os_test", 0);
    await expect(resetTestDatabase(database)).rejects.toThrow(/missing its reserved users/);
    expect(database.sent.some((sql) => sql.startsWith("TRUNCATE"))).toBe(false);
  });
});
