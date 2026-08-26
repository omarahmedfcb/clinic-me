import { randomUUID } from "node:crypto";
import { prisma } from "../../src/prisma/client.ts";
import { injectedIdOnly } from "../../src/prisma/injected.ts";
import { createTestTenant, deleteTestTenant, deleteTestUser } from "./fixtures.ts";

/**
 * `users.locale` is the per-user interface-language override of SCHEMA-DECISIONS.md D20.
 *
 * The column carries two guarantees that are invisible in the Prisma schema — it is `String?`
 * there, and nothing in TypeScript stops `"AR"`, `"arabic"` or `""` — so both live in a CHECK
 * constraint, and both are asserted here rather than trusted.
 *
 * The nullability is the subtler of the two and the easier to break later. NULL means "no override,
 * follow the tenant", and it must stay distinguishable from an explicit `'ar'`: a `DEFAULT 'ar'`
 * added in some future migration would make every user who never opened the setting look like they
 * had chosen Arabic, and a clinic switching its default to English would find it changed nothing
 * for anybody. That failure is completely silent — every row still holds a valid locale.
 */

describe("users.locale (D20)", () => {
  const createdUserIds: string[] = [];

  async function createUser(locale: string | null): Promise<string> {
    const id = randomUUID();
    await prisma.user.create({
      // Users are not tenant-scoped, so the extension supplies only the id.
      data: injectedIdOnly({
        id,
        phoneE164: `+2012${id.replace(/-/g, "").slice(0, 8)}`,
        passwordHash: "test-hash-not-real",
        fullName: "Locale Test User",
        status: "ACTIVE",
        locale,
      }),
    });
    createdUserIds.push(id);
    return id;
  }

  afterAll(async () => {
    for (const id of createdUserIds) await deleteTestUser(id);
  });

  test("accepts the two supported locales", async () => {
    for (const locale of ["ar", "en"]) {
      const id = await createUser(locale);
      const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { locale: true } });
      expect(user.locale).toBe(locale);
    }
  });

  test("defaults to NULL, meaning no override rather than a chosen Arabic", async () => {
    const id = randomUUID();
    await prisma.user.create({
      data: injectedIdOnly({
        id,
        phoneE164: `+2013${id.replace(/-/g, "").slice(0, 8)}`,
        passwordHash: "test-hash-not-real",
        fullName: "No Override User",
        status: "ACTIVE",
      }),
    });
    createdUserIds.push(id);

    const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { locale: true } });
    // Not "ar". A DEFAULT here would erase the difference between "never chose" and "chose Arabic",
    // and the D20 resolution chain depends on telling those apart.
    expect(user.locale).toBeNull();
  });

  test("rejects a locale outside the supported set", async () => {
    // "AR" is the realistic one: a case-mismatched value that looks correct in a config file and
    // would fall through the resolution chain to whatever the frontend does with an unknown locale.
    for (const invalid of ["AR", "arabic", "en-GB", "", "fr"]) {
      await expect(createUser(invalid)).rejects.toThrow(/users_locale_supported|constraint/i);
    }
  });

  test("tenants.locale is constrained too, so the same domain has one rule", async () => {
    // It was unconstrained TEXT from the initial migration until D20's change. Two columns holding
    // the same value domain under different rules is its own inconsistency.
    const tenantId = await createTestTenant();
    try {
      await expect(
        prisma.tenant.update({ where: { id: tenantId }, data: { locale: "arabic" } }),
      ).rejects.toThrow(/tenants_locale_supported|constraint/i);
    } finally {
      await deleteTestTenant(tenantId);
    }
  });
});
