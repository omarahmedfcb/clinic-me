import type { CallHandler, ExecutionContext } from "@nestjs/common";
import { Logger } from "@nestjs/common";
import { firstValueFrom, from, throwError } from "rxjs";
import { prisma } from "../../src/prisma/client.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { auditContext } from "../../src/common/audit-context.ts";
import { AuditInterceptor } from "../../src/common/audit.interceptor.ts";
import { PrismaService } from "../../src/prisma/prisma.service.ts";
import type { AuthenticatedRequest } from "../../src/common/auth.guard.ts";
import { createTestTenant, createTestUser, deleteTestTenant, deleteTestUser } from "./fixtures.ts";

const AUTH_CLAIMS = (tenantId: string, userId: string) => ({
  sub: userId,
  membershipId: "membership-1",
  tenantId,
  role: "DOCTOR" as const,
  permissions: [],
});

function fakeContext(method: string, authClaims: AuthenticatedRequest["authClaims"]): ExecutionContext {
  const request: Partial<AuthenticatedRequest> = {
    method,
    originalUrl: "/some/route",
    ip: "127.0.0.1",
    headers: { "user-agent": "jest" } as AuthenticatedRequest["headers"],
    authClaims,
  };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

function fakeHandler(work: () => Promise<unknown>): CallHandler {
  return { handle: () => from(work()) };
}

function fakeFailingHandler(message: string): CallHandler {
  return { handle: () => throwError(() => new Error(message)) };
}

async function latestAuditRowFor(entityId: string) {
  return prisma.auditLog.findFirst({ where: { entityId }, orderBy: { createdAt: "desc" } });
}

describe("AuditInterceptor", () => {
  const interceptor = new AuditInterceptor({ client: prisma } as PrismaService);
  let tenantId: string;
  let userId: string;
  let patientId: string;

  beforeAll(async () => {
    tenantId = await createTestTenant();
    userId = await createTestUser();
    const patient = await withTenant(tenantId, async (tx) =>
      tx.patient.create({
        data: { fullName: "Original Name", phoneE164: "+201000000077", relationshipToContact: "SELF", status: "ACTIVE" } as never,
      }),
    );
    patientId = patient.id;
  });

  afterAll(async () => {
    await withTenant(tenantId, async (tx) => tx.patient.deleteMany());
    await deleteTestUser(userId);
    await deleteTestTenant(tenantId);
    await prisma.$disconnect();
  });

  test("writes actor, tenant, action, entity type/id, and before/after state on a real mutation", async () => {
    const claims = AUTH_CLAIMS(tenantId, userId);
    const handler = fakeHandler(async () => {
      // A genuine service-shaped mutation: read-then-write inside withTenant(), reporting
      // before/after into auditContext exactly as a real service would -- this is real Postgres
      // I/O through the real tenant-scoping extension, not a mock standing in for one.
      const before = await withTenant(tenantId, async (tx) => tx.patient.findUniqueOrThrow({ where: { id: patientId } }));
      const after = await withTenant(tenantId, async (tx) =>
        tx.patient.update({ where: { id: patientId }, data: { fullName: "Updated Name" } as never }),
      );
      auditContext.record({
        entityType: "patient",
        entityId: patientId,
        previousState: { fullName: before.fullName },
        newState: { fullName: after.fullName },
      });
      return after;
    });

    await firstValueFrom(interceptor.intercept(fakeContext("PATCH", claims), handler));

    const row = await latestAuditRowFor(patientId);
    expect(row?.actorUserId).toBe(userId);
    expect(row?.actorRole).toBe("DOCTOR");
    expect(row?.tenantId).toBe(tenantId);
    expect(row?.action).toBe("UPDATE"); // inferred from PATCH
    expect(row?.entityType).toBe("patient");
    expect(row?.entityId).toBe(patientId);
    expect(row?.previousState).toEqual({ fullName: "Original Name" });
    expect(row?.newState).toEqual({ fullName: "Updated Name" });
    expect(row?.ipAddress).toBe("127.0.0.1");
    expect(row?.userAgent).toBe("jest");
  });

  test("infers CREATE from POST and DELETE from DELETE, not just UPDATE from PATCH", async () => {
    const claims = AUTH_CLAIMS(tenantId, userId);

    const created = await withTenant(tenantId, async (tx) =>
      tx.patient.create({
        data: { fullName: "Created Via Post", phoneE164: "+201000000066", relationshipToContact: "SELF", status: "ACTIVE" } as never,
      }),
    );
    await firstValueFrom(
      interceptor.intercept(
        fakeContext("POST", claims),
        fakeHandler(async () => {
          auditContext.record({ entityType: "patient", entityId: created.id, newState: { fullName: created.fullName } });
          return created;
        }),
      ),
    );
    expect((await latestAuditRowFor(created.id))?.action).toBe("CREATE");

    await firstValueFrom(
      interceptor.intercept(
        fakeContext("DELETE", claims),
        fakeHandler(async () => {
          auditContext.record({ entityType: "patient", entityId: created.id, previousState: { fullName: created.fullName } });
          return undefined;
        }),
      ),
    );
    expect((await latestAuditRowFor(created.id))?.action).toBe("DELETE");
  });

  test("writes nothing on a read", async () => {
    const claims = AUTH_CLAIMS(tenantId, userId);
    const countBefore = await prisma.auditLog.count({ where: { tenantId } });

    const handler = fakeHandler(async () => {
      // Even if a read handler *did* call record() (it shouldn't), a GET must never reach
      // AuditInterceptor's write path at all -- the method check happens before auditContext is
      // ever entered.
      auditContext.record({ entityType: "patient", entityId: patientId, newState: {} });
      return withTenant(tenantId, async (tx) => tx.patient.findUnique({ where: { id: patientId } }));
    });

    await firstValueFrom(interceptor.intercept(fakeContext("GET", claims), handler));

    expect(await prisma.auditLog.count({ where: { tenantId } })).toBe(countBefore);
  });

  test("a failed mutation writes no audit row", async () => {
    const claims = AUTH_CLAIMS(tenantId, userId);
    const countBefore = await prisma.auditLog.count({ where: { tenantId } });

    await expect(
      firstValueFrom(interceptor.intercept(fakeContext("POST", claims), fakeFailingHandler("simulated mutation failure"))),
    ).rejects.toThrow("simulated mutation failure");

    expect(await prisma.auditLog.count({ where: { tenantId } })).toBe(countBefore);
  });

  test("an audit-write failure is logged but does not fail the mutation's own response", async () => {
    // A property the concatMap() fix introduces on purpose: the write is now awaited before the
    // response emits (closing the race the earlier tap()-based version had), but if the write
    // itself fails, that must not turn into a failed response for a mutation that already
    // succeeded -- an entityId that isn't a valid UUID fails at the database, not in application
    // code, so this exercises the real error path, not a mocked one.
    const claims = AUTH_CLAIMS(tenantId, userId);
    const errorSpy = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);

    try {
      const result = await firstValueFrom(
        interceptor.intercept(
          fakeContext("POST", claims),
          fakeHandler(async () => {
            auditContext.record({ entityType: "patient", entityId: "not-a-valid-uuid", newState: {} });
            return { mutationSucceeded: true };
          }),
        ),
      );
      expect(result).toEqual({ mutationSucceeded: true });
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy.mock.calls[0]?.[0]).toContain("Failed to write audit_logs row");
    } finally {
      errorSpy.mockRestore();
    }
  });

  test("logs a warning and writes nothing when the service never calls auditContext.record()", async () => {
    const claims = AUTH_CLAIMS(tenantId, userId);
    const countBefore = await prisma.auditLog.count({ where: { tenantId } });
    const warnSpy = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);

    try {
      await firstValueFrom(interceptor.intercept(fakeContext("POST", claims), fakeHandler(async () => ({ ok: true }))));
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain("no audit detail recorded");
    } finally {
      warnSpy.mockRestore();
    }

    expect(await prisma.auditLog.count({ where: { tenantId } })).toBe(countBefore);
  });

  test("the audit write is architecturally independent of the mutation's own transaction", async () => {
    // Not a rollback scenario -- if the mutation's transaction rolled back, next.handle() would
    // throw and, per the "failed mutation writes no row" test above, nothing would be written
    // either way. What's actually provable is the structural claim underneath that: the audit
    // write is never threaded through the service's own `tx`, so a successful mutation's audit
    // row is durable independent of anything that happens afterward, including in a later,
    // unrelated transaction. Demonstrated here by performing the business write and the audit
    // write as two genuinely separate withTenant() calls (each its own transaction) and
    // confirming both persisted, exactly as production code does.
    const claims = AUTH_CLAIMS(tenantId, userId);
    const patient = await withTenant(tenantId, async (tx) =>
      tx.patient.create({
        data: { fullName: "Independent Write Check", phoneE164: "+201000000055", relationshipToContact: "SELF", status: "ACTIVE" } as never,
      }),
    );

    await firstValueFrom(
      interceptor.intercept(
        fakeContext("POST", claims),
        fakeHandler(async () => {
          auditContext.record({ entityType: "patient", entityId: patient.id, newState: { fullName: patient.fullName } });
          return patient;
        }),
      ),
    );

    const businessRow = await withTenant(tenantId, async (tx) => tx.patient.findUniqueOrThrow({ where: { id: patient.id } }));
    const auditRow = await latestAuditRowFor(patient.id);
    expect(businessRow.id).toBe(patient.id);
    expect(auditRow?.entityId).toBe(patient.id);
  });
});

/**
 * BREAK_GLASS_ACCESS and READ_SENSITIVE (AuditAction, SCHEMA-DECISIONS.md D8) are not reconciled
 * by this interceptor, deliberately: both describe auditing a *read* under specific conditions --
 * a platform admin's break-glass grant, or a doctor reading a visit they didn't author
 * (ARCHITECTURE.md §8's "every read of VisitDetailDto ... writes an audit_logs entry"). Neither
 * mechanism has an endpoint to attach to yet: VisitDetailDto and the break-glass access_grants
 * flow are both out of Phase 1's scope (docs/PHASE-1.md §2). "Writes nothing on a read" is correct
 * for everything Phase 1 actually has. These two enum values exist now because D8 is the
 * authoritative full enum list, not because Phase 1 implements what triggers them -- that's
 * Phase 4+ (clinical content) / whenever break-glass access is built, as a narrow, deliberately
 * opt-in mechanism (e.g. a read-side decorator), not a blanket "audit every GET" default, which
 * would be noisy and wrong for ordinary reads.
 */
