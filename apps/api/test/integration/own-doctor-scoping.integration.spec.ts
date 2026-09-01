import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { AppointmentsController } from "../../src/modules/appointments/appointments.controller.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { QueueController } from "../../src/modules/queue/queue.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

/**
 * `own` scoping, over HTTP, for every reader that takes a `doctorId`.
 *
 * ## What this exists to prove
 *
 * `common/permissions.ts` states that `PermissionGuard` cannot decide `own`: it proves the role has
 * *some* access to the capability, and telling `own` from `full` needs the resource in hand, which a
 * route-level guard checking a JWT claim never has. `PHASE-1.md` turned that into a standing
 * requirement — **`own`-scoped routes ship with a test that the query is scoped, not that the guard
 * allowed the request.** The founder's framing: *the guard permits the request; the query has to
 * scope it.*
 *
 * Hiding the doctor picker in the web app proved nothing about any of this. A doctor who opened
 * devtools and edited a query parameter still read a colleague's day, 200. **So every assertion here
 * is made with a real `DOCTOR` token against a real colleague's id — the request a hidden control
 * cannot prevent.**
 *
 * ## Why the two doctors have different numbers of appointments
 *
 * Three for the caller, one for the colleague. Equal counts hide the exact bug this is about: a
 * filter that returns the wrong doctor's rows still returns the right *number* of them, so the
 * assertion passes while the scoping is inverted.
 *
 * ## Why a colleague's id and a nonexistent id are asserted to be identical
 *
 * A 404 that only appears for real-but-forbidden ids is an existence oracle: it tells the caller
 * which uuids name a doctor in this clinic. `PHASE-3.md`'s Definition of Done asks for
 * "404, and *indistinguishable* from a nonexistent id", which is the same reasoning as the
 * cross-tenant 404 in `CLAUDE.md`.
 */
@Module({
  controllers: [AppointmentsController, QueueController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class ScopingTestModule {}

describe("own scoping for every doctorId reader", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let fixture: ClinicFixture;

  /** The colleague: a second doctor in the same tenant, whose rows must never come back. */
  let colleagueDoctorId: string;
  let doctorToken: string;
  let receptionToken: string;

  const DATE = "2026-09-01"; // A Tuesday, clear of any Egyptian DST transition.
  const NOON = new Date("2026-09-01T09:00:00Z"); // 12:00 Cairo, +03

  /** A uuid that names nothing. The control for the existence-oracle assertions. */
  const NOWHERE = "00000000-0000-4000-8000-000000000000";

  const get = async (path: string, token: string): Promise<Response> =>
    fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}` } });

  beforeAll(async () => {
    fixture = await seedClinic();
    // A membership is unique per (user, tenant), so the colleague is a second human. That is also
    // the realistic shape: two doctors in one clinic are two logins.
    const colleagueUserId = await createTestUser();

    await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      const colleagueMembershipId = randomUUID();
      await tx.membership.create({
        data: injected({
          id: colleagueMembershipId,
          userId: colleagueUserId,
          role: "DOCTOR",
          status: "ACTIVE",
        }),
      });

      colleagueDoctorId = randomUUID();
      await tx.doctor.create({
        data: injected({
          id: colleagueDoctorId,
          membershipId: colleagueMembershipId,
          specialty: "Cardiology",
          licenseNumber: `LIC-${colleagueDoctorId.replace(/-/g, "").slice(0, 8)}`,
          title: "Dr.",
        }),
      });

      // Deliberately unequal: three for the caller, one for the colleague.
      const make = async (doctorId: string, minute: number): Promise<void> => {
        const start = new Date(NOON.getTime() + minute * 60_000);
        await tx.appointment.create({
          data: injected({
            id: randomUUID(),
            patientId: fixture.patientId,
            doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: start,
            scheduledEnd: new Date(start.getTime() + 30 * 60_000),
            status: "ARRIVED",
            source: "RECEPTION",
            arrivedAt: start,
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        });
      };
      await make(fixture.doctorId, 0);
      await make(fixture.doctorId, 30);
      await make(fixture.doctorId, 60);
      await make(colleagueDoctorId, 90);
    });

    doctorToken = await issueAccessToken({
      sub: fixture.userId,
      // The membership the seeded doctor row hangs off. This is what makes the token a *specific*
      // doctor rather than merely a role.
      membershipId: fixture.membershipId,
      tenantId: fixture.tenantId,
      role: "DOCTOR",
    });

    receptionToken = await issueAccessToken({
      sub: fixture.userId,
      membershipId: randomUUID(),
      tenantId: fixture.tenantId,
      role: "RECEPTIONIST",
    });

    app = await NestFactory.create<NestExpressApplication>(ScopingTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (app !== undefined) await app.close();
    await teardownClinic(fixture);
    await prisma.$disconnect();
  });

  describe("the day view", () => {
    test("a doctor asking for a colleague's day gets 404, not the colleague's day", async () => {
      const response = await get(`/schedule/day?doctorId=${colleagueDoctorId}&date=${DATE}`, doctorToken);
      expect(response.status).toBe(404);
    });

    test("that 404 is indistinguishable from a doctor who does not exist", async () => {
      const forbidden = await get(`/schedule/day?doctorId=${colleagueDoctorId}&date=${DATE}`, doctorToken);
      const nonexistent = await get(`/schedule/day?doctorId=${NOWHERE}&date=${DATE}`, doctorToken);

      expect(forbidden.status).toBe(nonexistent.status);
      expect(await forbidden.json()).toEqual(await nonexistent.json());
    });

    test("a doctor asking for their own day still gets it", async () => {
      const response = await get(`/schedule/day?doctorId=${fixture.doctorId}&date=${DATE}`, doctorToken);
      expect(response.status).toBe(200);
    });

    test("reception may still read any doctor's day — the parameter is only pinned for a doctor", async () => {
      const response = await get(`/schedule/day?doctorId=${colleagueDoctorId}&date=${DATE}`, receptionToken);
      expect(response.status).toBe(200);
    });
  });

  describe("the week grid", () => {
    test("a doctor asking for a colleague's week gets 404", async () => {
      const response = await get(
        `/schedule/range?doctorId=${colleagueDoctorId}&from=${DATE}&to=${DATE}`,
        doctorToken,
      );
      expect(response.status).toBe(404);
    });

    test("reception may still read a colleague's week", async () => {
      const response = await get(
        `/schedule/range?doctorId=${colleagueDoctorId}&from=${DATE}&to=${DATE}`,
        receptionToken,
      );
      expect(response.status).toBe(200);
    });
  });

  describe("the queue", () => {
    /**
     * The queue's parameter is optional, which is what made it the worst of the three: a doctor did
     * not have to forge anything, only omit something, to receive the whole clinic.
     */
    test("a doctor omitting doctorId gets only their own patients, not the clinic's", async () => {
      const response = await get(`/queue/today?date=${DATE}`, doctorToken);
      expect(response.status).toBe(200);

      const body = (await response.json()) as { entries: { doctorId: string }[] };
      expect(body.entries).toHaveLength(3);
      expect(body.entries.every((e) => e.doctorId === fixture.doctorId)).toBe(true);
    });

    test("a doctor naming a colleague gets nothing, exactly as for a doctor who does not exist", async () => {
      const forbidden = await get(`/queue/today?date=${DATE}&doctorId=${colleagueDoctorId}`, doctorToken);
      const nonexistent = await get(`/queue/today?date=${DATE}&doctorId=${NOWHERE}`, doctorToken);

      expect(forbidden.status).toBe(nonexistent.status);
      expect(await forbidden.json()).toEqual(await nonexistent.json());
      expect(((await (await get(`/queue/today?date=${DATE}&doctorId=${colleagueDoctorId}`, doctorToken)).json()) as { entries: unknown[] }).entries).toHaveLength(0);
    });

    test("reception sees the whole room — all four, both doctors", async () => {
      const response = await get(`/queue/today?date=${DATE}`, receptionToken);
      expect(response.status).toBe(200);

      const body = (await response.json()) as { entries: { doctorId: string }[] };
      expect(body.entries).toHaveLength(4);
      expect(new Set(body.entries.map((e) => e.doctorId))).toEqual(
        new Set([fixture.doctorId, colleagueDoctorId]),
      );
    });
  });
});
