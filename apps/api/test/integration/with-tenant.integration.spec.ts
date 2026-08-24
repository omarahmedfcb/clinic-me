import { randomUUID } from "node:crypto";
import { prisma } from "../../src/prisma/client.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestTenant, createTestUser, deleteTestTenant, deleteTestUser } from "./fixtures.ts";

/**
 * Ports the withTenant() smoke script run by hand across the last three sessions (id/tenantId
 * injection, mismatch rejection, remainingMinor rejection, nested-write rejection, cross-tenant
 * isolation, fresh-call re-binding) into the repo, against the dedicated clinic_os_test database,
 * connected as clinic_os_app via TEST_APP_DATABASE_URL (bound in test/integration/setup-env.ts).
 */
describe("withTenant end-to-end", () => {
  let tenantA: string;
  let tenantB: string;
  let userId: string;

  beforeAll(async () => {
    tenantA = await createTestTenant();
    tenantB = await createTestTenant();
    userId = await createTestUser();
  });

  afterAll(async () => {
    await withTenant(tenantA, actorFor(userId), async (tx) => tx.patient.deleteMany()).catch(() => undefined);
    await withTenant(tenantB, actorFor(userId), async (tx) => tx.patient.deleteMany()).catch(() => undefined);
    await deleteTestTenant(tenantA);
    await deleteTestTenant(tenantB);
    await deleteTestUser(userId);
    await prisma.$disconnect();
  });

  test("rejects a malformed tenantId before touching the database", async () => {
    await expect(
      withTenant("not-a-uuid", actorFor(userId), async (tx) => tx.patient.findMany()),
    ).rejects.toThrow("not a well-formed UUID");
  });

  test("auto-injects id and tenantId on create, with nothing but withTenant()", async () => {
    const created = await withTenant(tenantA, actorFor(userId), async (tx) =>
      tx.patient.create({
        data: {
          fullNameAr: "Patient A",
          phoneE164: `+2012${randomUUID().replace(/-/g, "").slice(0, 8)}`,
          relationshipToContact: "SELF",
          status: "ACTIVE",
        } as never,
      }),
    );
    expect(typeof created.id).toBe("string");
    expect(created.id.length).toBeGreaterThan(0);
    expect(created.tenantId).toBe(tenantA);
  });

  test("rejects an explicit tenantId that does not match the bound context", async () => {
    await expect(
      withTenant(tenantA, actorFor(userId), async (tx) =>
        tx.patient.create({
          data: {
            fullNameAr: "Sneaky",
            phoneE164: `+2013${randomUUID().replace(/-/g, "").slice(0, 8)}`,
            relationshipToContact: "SELF",
            status: "ACTIVE",
            tenantId: tenantB,
          } as never,
        }),
      ),
    ).rejects.toThrow("does not match");
  });

  test("rejects a write to Payment.remainingMinor before it reaches Postgres", async () => {
    const patient = await withTenant(tenantA, actorFor(userId), async (tx) =>
      tx.patient.create({
        data: {
          fullNameAr: "Patient For Payment",
          phoneE164: `+2014${randomUUID().replace(/-/g, "").slice(0, 8)}`,
          relationshipToContact: "SELF",
          status: "ACTIVE",
        } as never,
      }),
    );

    await expect(
      withTenant(tenantA, actorFor(userId), async (tx) =>
        tx.payment.create({
          data: {
            patientId: patient.id,
            servicePriceMinor: 10000,
            amountDueMinor: 10000,
            amountPaidMinor: 0,
            method: "CASH",
            status: "UNPAID",
            remainingMinor: 9999,
          } as never,
        }),
      ),
    ).rejects.toThrow("GENERATED column");
  });

  test("rejects a nested create on a tenant-scoped relation immediately", async () => {
    await expect(
      withTenant(tenantA, actorFor(userId), async (tx) =>
        tx.patient.create({
          data: {
            fullNameAr: "Nested Patient",
            phoneE164: `+2015${randomUUID().replace(/-/g, "").slice(0, 8)}`,
            relationshipToContact: "SELF",
            status: "ACTIVE",
            visits: { create: [{ status: "DRAFT" }] },
          } as never,
        }),
      ),
    ).rejects.toThrow('nested "create" is not allowed');
  });

  test("isolates reads across tenants and re-binds correctly on a fresh call", async () => {
    const seenFromB = await withTenant(tenantB, actorFor(userId), async (tx) => tx.patient.findMany());
    expect(seenFromB).toHaveLength(0);

    const seenFromAOnce = await withTenant(tenantA, actorFor(userId), async (tx) => tx.patient.findMany());
    const countBefore = seenFromAOnce.length;
    expect(countBefore).toBeGreaterThan(0);

    // A brand new withTenant() call is a brand new transaction with no carried-over state --
    // this proves SET LOCAL's transaction scoping, not leftover connection state.
    const seenFromAAgain = await withTenant(tenantA, actorFor(userId), async (tx) => tx.patient.findMany());
    expect(seenFromAAgain).toHaveLength(countBefore);
  });
});
