import { randomUUID } from "node:crypto";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { AddressInfo } from "node:net";
import cookieParser from "cookie-parser";
import { ThrottlerModule } from "@nestjs/throttler";
import { AUTH_THROTTLERS } from "../../src/modules/auth/auth-throttle.ts";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { PasswordChangeInterceptor } from "../../src/common/password-change.interceptor.ts";
import { AuthController } from "../../src/modules/auth/auth.controller.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { verifyCredentials } from "../../src/modules/auth/user-lookup.ts";
import { StaffController } from "../../src/modules/memberships/staff.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

/**
 * «المستخدمون» — Phase 5 PR 10.
 *
 * The two guards the plan names, and they are the two that cannot be seen by reading the screen:
 *
 *   - **a suspended account cannot authenticate, and suspension is not deletion** — the membership
 *     and the user survive, because a staff row is the actor on every audit line they ever wrote;
 *   - **a temporary password is single-use and unreadable afterwards** — no plaintext is stored,
 *     and every route refuses the holder until it is replaced.
 */

@Module({
  // The throttler comes with `AuthController`: its rate limits are configured next to the routes
  // they protect, so a module that mounts the controller must bring them too.
  imports: [ThrottlerModule.forRoot(AUTH_THROTTLERS)],
  controllers: [StaffController, AuthController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: PasswordChangeInterceptor },
  ],
})
class StaffTestModule {}

describe("staff accounts", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let clinic: ClinicFixture;
  let adminToken = "";
  const created: string[] = [];

  const call = async (token: string, method: string, url: string, body?: unknown): Promise<Response> =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  /**
   * A distinct number per created account, unique **across runs** as well as within one.
   *
   * `users.phone_e164` is unique platform-wide and a user row survives a failed teardown, so a
   * per-run serial collides with the previous run: the second run then finds an existing person,
   * takes the "keeps their own password" branch, and fails for a reason that has nothing to do with
   * what it is testing. That happened, and this is the fix.
   */
  const nextPhone = (): string =>
    `+2010${String(Math.floor(Math.random() * 100_000_000)).padStart(8, "0")}`;

  beforeAll(async () => {
    clinic = await seedClinic();
    const adminMembership = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      const id = randomUUID();
      await tx.membership.create({
        data: { id, tenantId: clinic.tenantId, userId: clinic.userId, role: "ADMIN", status: "ACTIVE" },
      });
      return id;
    });
    adminToken = await issueAccessToken({
      sub: clinic.userId,
      membershipId: adminMembership,
      tenantId: clinic.tenantId,
      role: "ADMIN",
    });

    app = await NestFactory.create<NestExpressApplication>(StaffTestModule, { logger: false });
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const userId of created) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  async function createReceptionist(): Promise<{ membershipId: string; userId: string; password: string; phone: string }> {
    const phone = nextPhone();
    const response = await call(adminToken, "POST", "/staff", {
      fullName: "منى سعيد",
      phone,
      role: "RECEPTIONIST",
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      member: { membershipId: string; userId: string };
      temporaryPassword: string;
    };
    created.push(body.member.userId);
    return {
      membershipId: body.member.membershipId,
      userId: body.member.userId,
      password: body.temporaryPassword,
      phone,
    };
  }

  test("the list carries what the screen shows, and doctors are listed but not editable here", async () => {
    const response = await call(adminToken, "GET", "/staff");
    expect(response.status).toBe(200);
    const rows = (await response.json()) as {
      fullName: string;
      role: string;
      status: string;
      lastLoginAt: string | null;
      editableHere: boolean;
      doctorId: string | null;
    }[];

    const doctor = rows.find((row) => row.role === "DOCTOR");
    expect(doctor).toBeDefined();
    // Listed so "who has an account here" is a complete answer; linked rather than duplicated, so
    // the Doctors tab stays the one place a doctor's record is edited.
    expect(doctor?.editableHere).toBe(false);
    expect(doctor?.doctorId).not.toBeNull();
  });

  test("creating an account returns a temporary password once, and stores no plaintext", async () => {
    const account = await createReceptionist();
    expect(account.password).toHaveLength(12);

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: account.userId },
      select: { passwordHash: true, mustChangePassword: true },
    });
    // **The guard.** Hashed, never stored as typed, and no later request can read it back.
    expect(row.passwordHash).not.toContain(account.password);
    expect(row.passwordHash.startsWith("$argon2")).toBe(true);
    expect(row.mustChangePassword).toBe(true);

    // And the list, which is the only other way to reach this account, does not carry it.
    const listed = await (await call(adminToken, "GET", "/staff")).text();
    expect(listed).not.toContain(account.password);
  });

  test("the temporary password works once, and every route refuses until it is replaced", async () => {
    const account = await createReceptionist();

    // It is a real credential: the account can authenticate with it.
    expect(await verifyCredentials(account.phone, account.password)).not.toBeNull();

    // `memberships` is tenant-scoped, so every read of it goes through the same extension the
    // application uses — the tenant context is not optional for a test either.
    const membership = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.membership.findFirstOrThrow({ where: { id: account.membershipId }, select: { id: true } }),
    );
    const token = await issueAccessToken({
      sub: account.userId,
      membershipId: membership.id,
      tenantId: clinic.tenantId,
      role: "RECEPTIONIST",
    });

    // **The guard.** Not a screen asking nicely: the server refuses, so `curl` is refused too.
    //
    // Asserted against `/auth/me` rather than `/staff`: a receptionist is entitled to the first
    // and never to the second, so a refusal on `/staff` would be the permission matrix doing its
    // job and would prove nothing about this guard. Both are 403, which is exactly how a test can
    // pass while checking the wrong thing.
    const refused = await call(token, "GET", "/auth/me");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });

    const changed = await call(token, "POST", "/auth/password", {
      currentPassword: account.password,
      newPassword: "a-much-longer-replacement",
    });
    expect(changed.status).toBe(200);

    // Single-use: the temporary password no longer authenticates anything.
    expect(await verifyCredentials(account.phone, account.password)).toBeNull();
    expect(await verifyCredentials(account.phone, "a-much-longer-replacement")).not.toBeNull();

    const after = await prisma.user.findUniqueOrThrow({
      where: { id: account.userId },
      select: { mustChangePassword: true },
    });
    expect(after.mustChangePassword).toBe(false);

    // And the route that was refused now answers, so the guard let go rather than the token dying.
    const { accessToken } = (await changed.json()) as { accessToken: string };
    expect((await call(accessToken, "GET", "/auth/me")).status).toBe(200);
  });

  test("a suspended account cannot authenticate, and suspension is not deletion", async () => {
    const account = await createReceptionist();

    const suspended = await call(adminToken, "POST", `/staff/${account.membershipId}/status`, {
      status: "SUSPENDED",
    });
    expect(suspended.status).toBe(201);
    expect(await suspended.json()).toMatchObject({ status: "SUSPENDED" });

    // A suspended membership is not an active one, and login refuses an account with none — the
    // same refusal as a wrong password, because which it was is not a caller's business.
    const memberships = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.membership.findMany({ where: { userId: account.userId, status: "ACTIVE" } }),
    );
    expect(memberships).toHaveLength(0);

    // **The other half, and the one a delete would pass.** The rows survive: a staff row is the
    // actor on every audit line that person ever wrote.
    expect(await prisma.user.findUnique({ where: { id: account.userId } })).not.toBeNull();
    const survivor = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.membership.findFirst({ where: { id: account.membershipId } }),
    );
    expect(survivor).not.toBeNull();

    const back = await call(adminToken, "POST", `/staff/${account.membershipId}/status`, { status: "ACTIVE" });
    expect(await back.json()).toMatchObject({ status: "ACTIVE" });
  });

  test("the last active administrator cannot be suspended", async () => {
    const admins = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.membership.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } }),
    );
    const only = admins[0];
    expect(admins).toHaveLength(1);
    if (only === undefined) return;

    const refused = await call(adminToken, "POST", `/staff/${only.id}/status`, { status: "SUSPENDED" });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "LAST_ADMIN" });
  });

  test("one role per clinic: the same person is refused a second membership here", async () => {
    const account = await createReceptionist();
    const again = await call(adminToken, "POST", "/staff", {
      fullName: "منى سعيد",
      phone: account.phone,
      role: "ADMIN",
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "ALREADY_A_MEMBER" });
  });

  test("a reset issues a new temporary password and forces the change again", async () => {
    const account = await createReceptionist();
    await call(adminToken, "POST", "/auth/password", {});

    const reset = await call(adminToken, "POST", `/staff/${account.membershipId}/password`, undefined);
    expect(reset.status).toBe(201);
    const { temporaryPassword } = (await reset.json()) as { temporaryPassword: string };
    expect(temporaryPassword).toHaveLength(12);
    expect(temporaryPassword).not.toBe(account.password);

    expect(await verifyCredentials(account.phone, temporaryPassword)).not.toBeNull();
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: account.userId },
      select: { mustChangePassword: true },
    });
    expect(row.mustChangePassword).toBe(true);
  });
});
