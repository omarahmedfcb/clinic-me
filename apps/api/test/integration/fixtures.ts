import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { generateFixturePhone } from "../fixture-phone.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withPlatformActor, withTenant } from "../../src/prisma/with-tenant.ts";

/** The database's clock, for comparing with rows it timestamps; never this machine's clock, which is another clock. */
export async function databaseNow(): Promise<Date> {
  return (await prisma.$queryRaw<{ t: Date }[]>`SELECT clock_timestamp() AS t`)[0]!.t;
}

/** withTenant() now requires an actor (D16); this is the one place tests build that value, always
 * from a real, already-created user id -- the row exists once the audit trigger's FK constraint
 * on audit_logs.actor_user_id starts enforcing that, which withTenant()'s own UUID-shape check
 * does not (deliberately -- it has no way to know a "real" id from a well-formed-but-fake one). */
export function actorFor(userId: string): ActorContext {
  return { userId, ip: "127.0.0.1", userAgent: "jest-integration-tests" };
}

/**
 * Fixture helpers shared across integration specs. Every scoped-model create below goes through
 * withTenant() -- the tenant-scoping extension throws if tenantContext isn't bound, regardless of
 * whether the specific table also carries Postgres RLS, so there is no lighter-weight path for
 * fixture setup than the one real code uses.
 */

export interface ClinicFixture {
  tenantId: string;
  userId: string;
  /**
   * The `DOCTOR` membership behind `doctorId`. Exposed because `own` scoping is decided on the
   * membership, not the user: `doctors.membership_id` is the only login-to-doctor link, and the
   * same human can hold memberships in two clinics.
   */
  membershipId: string;
  doctorId: string;
  serviceId: string;
  patientId: string;
  /** The clinic's default branch, created with it by trigger. */
  branchId: string;
}

function shortDigits(id: string): string {
  return id.replace(/-/g, "").slice(0, 8);
}

export async function createTestTenant(): Promise<string> {
  const id = randomUUID();
  await prisma.tenant.create({
    data: {
      id,
      name: `Test Tenant ${shortDigits(id)}`,
      slug: `test-tenant-${id}`,
      phone: "+201000000000",
      address: "Cairo",
      // The phone-parsing hint §18b has always assumed, and now a column (pilot-readiness 0b).
      country: "EG",
      locale: "ar",
      currency: "EGP",
      status: "ACTIVE",
      // Room for the extra branches the branch specs create; the limit itself is tested in branch-limit.
      maxBranches: 5,
      // Room for the extra doctors many specs create; the limit itself is tested in doctor-limit (G1a).
      maxDoctors: 50,
      settings: {},
    },
  });
  return id;
}

export async function deleteTestTenant(tenantId: string): Promise<void> {
  await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
}

export async function createTestUser(): Promise<string> {
  const id = randomUUID();
  await prisma.user.create({
    data: {
      id,
      phoneE164: generateFixturePhone(),
      passwordHash: "test-hash-not-real",
      fullName: "Test User",
      status: "ACTIVE",
    },
  });
  return id;
}

/**
 * A fixed authenticator seed for fixtures, so a spec can produce a live code for a known instant.
 *
 * Not a secret in any sense that matters: it exists only in `clinic_os_test`, which the integration
 * suite recreates, and the production path (`create-platform-admin.ts`) never supplies one.
 */
export const FIXTURE_TOTP_SECRET = "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU";

/**
 * Turns an existing user into an operator that can actually sign in.
 *
 * All three of role, flag and a **confirmed second factor** are required from 2026-09-15: a CHECK
 * refuses the flag without a role, and `PlatformAuthGuard` refuses an operator with no confirmed
 * authenticator. Written once here because three specs were each setting two of the three.
 */
export async function makeOperator(
  userId: string,
  options: { platformRole?: string; passwordHash?: string } = {},
): Promise<void> {
  await withPlatformActor(actorFor(userId), (tx) =>
    tx.user.update({
      where: { id: userId },
      data: {
        isPlatformAdmin: true,
        platformRole: options.platformRole ?? "OWNER",
        status: "ACTIVE",
        totpSecret: FIXTURE_TOTP_SECRET,
        totpConfirmedAt: new Date("2026-09-15T00:00:00.000Z"),
        ...(options.passwordHash === undefined ? {} : { passwordHash: options.passwordHash }),
      },
    }),
  );
}

export async function deleteTestUser(userId: string): Promise<void> {
  await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
}

/**
 * Reads `audit_logs` as the **superuser**, for rows a tenant session can never see.
 *
 * **Do not assert an operator's audit rows through `prisma`.** An operator holds no membership, so
 * their rows carry `tenant_id = NULL`, and D17's policy shows a NULL-tenant row to no tenant
 * session at all — which is the point: the vendor's trail is deliberately absent from every
 * clinic's audit screen. `clinic_os_app` is NOBYPASSRLS, so a query through the application client
 * returns an empty array and the assertion passes a far weaker claim than it appears to.
 *
 * That is exactly what happened on 2026-09-16: two assertions on
 * `OPERATOR_RECOVERY_CODE_USED` found nothing, and the rows were there the whole time. This helper
 * exists so the next person does not rediscover it.
 *
 * `where` is a SQL fragment with `$1`-style placeholders, so the caller still parameterises.
 */
export async function readPlatformAuditRows(
  where: string,
  params: readonly unknown[],
): Promise<Record<string, unknown>[]> {
  const client = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
  await client.connect();
  try {
    const result = await client.query(
      `SELECT action, entity_type, entity_id, tenant_id, actor_user_id, actor_role, new_state
         FROM audit_logs
        WHERE ${where}
        ORDER BY created_at ASC`,
      [...params],
    );
    return result.rows as Record<string, unknown>[];
  } finally {
    await client.end();
  }
}

/** Seeds one tenant with a doctor (and the user/membership behind it), a service, and a patient. */
export async function seedClinic(): Promise<ClinicFixture> {
  const tenantId = await createTestTenant();
  const userId = await createTestUser();

  const { membershipId, doctorId, serviceId, patientId, branchId } = await withTenant(tenantId, actorFor(userId), async (tx) => {
    const membershipId = randomUUID();
    await tx.membership.create({
      data: injected({ id: membershipId, userId, role: "DOCTOR", status: "ACTIVE" }),
    });

    const doctorId = randomUUID();
    await tx.doctor.create({
      data: injected({
        id: doctorId,
        membershipId,
        specialty: "General",
        licenseNumber: `LIC-${shortDigits(doctorId)}`,
        title: "Dr.",
      }),
    });

    const serviceId = randomUUID();
    await tx.service.create({
      data: injected({
        id: serviceId,
        nameAr: "كشف",
        nameEn: "Consult",
        type: "NEW",
        durationMinutes: 30,
        priceMinor: 10000,
      }),
    });

    const patientId = randomUUID();
    await tx.patient.create({
      data: injected({
        id: patientId,
        fullNameAr: "Test Patient",
        phoneE164: generateFixturePhone("+2011"),
        relationshipToContact: "SELF",
        status: "ACTIVE",
      }),
    });

    const branchId = (await tx.branch.findFirstOrThrow({ where: { isDefault: true }, select: { id: true } })).id;
    return { membershipId, doctorId, serviceId, patientId, branchId };
  });

  return { tenantId, userId, membershipId, doctorId, serviceId, patientId, branchId };
}

export async function teardownClinic(fixture: ClinicFixture): Promise<void> {
  // payment_adjustments, visit_revisions, appointment_events, and audit_logs are append-only
  // (D5) -- BEFORE UPDATE OR DELETE triggers reject the delete unconditionally, for every role,
  // including this one. A test that creates any of those rows (sql-guarantees.integration.spec.ts
  // does, deliberately) makes deletion impossible not just for that row but, via ON DELETE
  // RESTRICT, for everything it references transitively -- its parent payment/visit/appointment,
  // and in turn patient/doctor/service/membership/tenant/user. That is the append-only guarantee
  // working correctly, not a cleanup bug. Cleanup here is therefore best-effort: this data is
  // inert, harmless, and confined to the disposable clinic_os_test database. A single failure
  // must not abort the whole attempt -- once one statement fails inside a transaction, Postgres
  // refuses every subsequent statement in it -- so this swallows failure at the transaction level
  // rather than trying to catch and continue past individual statements within one transaction.
  try {
    await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      // First, and the reason it is here: the dispatcher's due-list is cross-tenant by design, so a
      // delivery left behind by a torn-down clinic is a row every later run finds and tries to send.
      await tx.webhookDelivery.deleteMany();
      await tx.botCredential.deleteMany();
      await tx.payment.deleteMany();
      await tx.visitProcedure.deleteMany();
      await tx.visit.deleteMany();
      await tx.appointment.deleteMany();
      await tx.patient.deleteMany();
      await tx.service.deleteMany();
      await tx.doctor.deleteMany();
      await tx.membership.deleteMany();
    });
  } catch {
    // best-effort; see comment above
  }
  await deleteTestUser(fixture.userId);
  await deleteTestTenant(fixture.tenantId);
}
