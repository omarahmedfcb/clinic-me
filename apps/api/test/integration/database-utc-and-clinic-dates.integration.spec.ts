// Ruled 2026-11-09: every session is UTC, the only zone Prisma's adapter stores and reads timestamptz correctly in, and a
// business date the database computes names the clinic's zone: a payment at 00:30 Cairo is that Cairo day's receipt.
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

async function freshSessionZone(url: string | undefined): Promise<string | undefined> {
  const client = new Client({ connectionString: url ?? "" });
  await client.connect();
  try {
    return (await client.query<{ TimeZone: string }>("SHOW TimeZone")).rows[0]?.TimeZone;
  } finally {
    await client.end();
  }
}

describe("UTC sessions, and business dates in the clinic's zone", () => {
  let fixture: ClinicFixture;
  const as = <T>(work: Parameters<typeof withTenant<T>>[2]) => withTenant(fixture.tenantId, actorFor(fixture.userId), work);

  beforeAll(async () => {
    fixture = await seedClinic();
    await as((tx) => tx.tenant.update({ where: { id: fixture.tenantId }, data: { timezone: "Africa/Cairo" } }));
  });

  afterAll(async () => {
    await teardownClinic(fixture);
  });

  test("a fresh session, as the migration role and as the app role, is UTC", async () => {
    expect(await freshSessionZone(process.env["DATABASE_URL"])).toBe("UTC");
    expect(await freshSessionZone(process.env["APP_DATABASE_URL"])).toBe("UTC");
  });

  test("the application's own connection is UTC, whatever the database's default", async () => {
    const rows = await as((tx) => tx.$queryRaw<{ zone: string }[]>`SELECT current_setting('TimeZone') AS zone`);
    expect(rows[0]?.zone).toBe("UTC");
  });

  test("a payment at 00:30 Cairo is that Cairo day's receipt, not the UTC day before", async () => {
    const id = randomUUID();
    const paidAt = new Date("2026-11-08T22:30:00Z");
    const row = await as((tx) => tx.payment.create({
      data: injected({ id, branchId: fixture.branchId, patientId: fixture.patientId, amountMinor: 10_000, method: "CASH", status: "PAID", paidAt }),
      select: { receiptDate: true, paidAt: true },
    }));
    expect(row.paidAt?.toISOString()).toBe("2026-11-08T22:30:00.000Z");
    expect(row.receiptDate.toISOString().slice(0, 10)).toBe("2026-11-09");
  });
});
