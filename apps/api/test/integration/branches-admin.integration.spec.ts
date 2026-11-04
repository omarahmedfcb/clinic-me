// Step 8 (BRANCHES-DESIGN §9 A): the clinic admin creates, edits and suspends branches within the operator's max_branches.
// The limit, the prefix rules and the future-bookings refusal are each proven here; deletion does not exist.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { uuidv7 } from "uuidv7";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("branches managed by the clinic admin (step 8)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  const users: string[] = [];
  let admin = "";

  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${admin}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  const branch = (n: number, prefix: string) => ({ name: `Branch ${n}`, address: "Giza", phone: "01000000099", receiptPrefix: prefix, invoicePrefix: prefix });
  const raiseLimitTo = (limit: number) =>
    as(async (tx) => {
      const { maxBranches } = await tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { maxBranches: true } });
      await tx.tenant.update({ where: { id: clinic.tenantId }, data: { maxBranches: limit } });
      await tx.branchLimitChange.create({ data: injected({ id: uuidv7(), previousLimit: maxBranches, newLimit: limit, reason: "test", changedBy: clinic.userId }) });
    });

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "ADMIN", status: "ACTIVE" }) }));
    admin = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id);
  });

  let second = "";

  test("a branch past the operator's limit is refused, naming the limit; within it, it is created and its review opened", async () => {
    await raiseLimitTo(1); // the fixture's clinic starts at 5; this test starts where a new clinic does
    expect(await call("POST", "/branches", branch(2, "B"))).toEqual({ status: 422, body: { code: "BRANCH_LIMIT_REACHED", params: { limit: 1 } } });
    await as((tx) => tx.scheduleException.create({ data: injected({ id: uuidv7(), doctorId: clinic.doctorId, branchId: clinic.branchId, scope: "ONE_BRANCH", date: new Date("2099-01-05"), type: "BLOCKED", reason: "away" }) }));
    await raiseLimitTo(2);
    const created = await call("POST", "/branches", branch(2, "B"));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ reviewCount: 1, activeBranches: 2 });
    second = created.body["id"] as string;
    expect(await call("POST", "/branches", branch(3, "C"))).toEqual({ status: 422, body: { code: "BRANCH_LIMIT_REACHED", params: { limit: 2 } } });
    const listed = await call("GET", "/branches");
    expect((listed.body["branches"] as { name: string; phone: string }[]).map((b) => [b.name, b.phone])).toEqual([[expect.any(String), expect.any(String)], ["Branch 2", "+201000000099"]]);
    expect((listed.body["branches"] as { pendingReviews: number }[]).map((b) => b.pendingReviews)).toEqual([0, 1]);
  });

  test("the list counts a branch's undecided exception reviews, and a decision takes one off", async () => {
    const [item] = (await call("GET", `/branches/${second}/exception-review`)).body["items"] as { id: string }[];
    expect((await call("PUT", `/branches/${second}/exception-review/${item!.id}`, { decision: "KEEP" })).status).toBe(200);
    const listed = (await call("GET", "/branches")).body["branches"] as { id: string; pendingReviews: number }[];
    expect(listed.find((b) => b.id === second)?.pendingReviews).toBe(0);
  });

  test("a prefix another branch uses is refused, and a phone that does not parse is refused", async () => {
    await raiseLimitTo(3);
    expect(await call("POST", "/branches", branch(3, "B"))).toEqual({ status: 409, body: { code: "PREFIX_TAKEN", params: {} } });
    expect(await call("POST", "/branches", { ...branch(3, "C"), phone: "12" })).toEqual({ status: 422, body: { code: "INVALID_PHONE", params: {} } });
    expect((await call("PATCH", `/branches/${second}`, { name: "Branch Two", printedWorkingHours: "Sun–Thu 12–9" })).status).toBe(200);
  });

  test("once a receipt is issued in a branch, its prefix is fixed", async () => {
    expect((await call("PATCH", `/branches/${second}`, { receiptPrefix: "BB" })).status).toBe(200);
    await as((tx) => tx.payment.create({ data: injected({ id: randomUUID(), branchId: second, patientId: clinic.patientId, amountMinor: 100, method: "CASH", status: "PAID", receiptDate: new Date("2026-11-02T00:00:00Z"), paidAt: new Date() }) }));
    expect(await call("PATCH", `/branches/${second}`, { receiptPrefix: "XX" })).toEqual({ status: 409, body: { code: "PREFIX_FIXED", params: {} } });
  });

  test("suspension is refused while a live booking is ahead in the branch, says how many, and goes through once it is moved", async () => {
    const id = randomUUID();
    const start = new Date(Date.now() + 7 * 86_400_000);
    await as((tx) => tx.appointment.create({ data: injected({ id, branchId: second, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
      scheduledStart: start, scheduledEnd: new Date(start.getTime() + 1_800_000), status: "BOOKED", source: "RECEPTION", createdBy: clinic.userId, updatedBy: clinic.userId }) }));
    expect(await call("POST", `/branches/${second}/suspend`, { reason: "closing" })).toEqual({ status: 409, body: { code: "BRANCH_HAS_FUTURE_BOOKINGS", params: { count: 1, at: start.toISOString() } } });
    await as((tx) => tx.appointment.update({ where: { id }, data: { status: "CANCELLED", cancellationReason: "moved" } }));
    expect((await call("POST", `/branches/${second}/suspend`, { reason: "closing" })).status).toBe(200);
    const listed = (await call("GET", "/branches")).body["branches"] as { id: string; status: string }[];
    expect(listed.find((b) => b.id === second)?.status).toBe("SUSPENDED");
  });

  test("the clinic's only active branch cannot be suspended", async () => {
    expect(await call("POST", `/branches/${clinic.branchId}/suspend`, { reason: "x" })).toEqual({ status: 422, body: { code: "LAST_ACTIVE_BRANCH", params: {} } });
  });
});
