// Ruled 2026-11-26: the doctor may add an addendum to any completed visit, stored append-only with its author and time and shown under the
// visit; the visit's own text is never edited. A draft takes none, the database refuses an edit or a delete, and reception reaches neither route.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { VisitAddendaController } from "../../src/modules/clinical/visit-addenda.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [ClinicalController, VisitAddendaController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class AddendaTestModule {}

const HOUR = 3_600_000;

describe("addenda to a completed visit", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  const tokens = { doctor: "", colleague: "", reception: "", stranger: "" };
  const users: string[] = [];
  let slot = 0;

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (who: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${tokens[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as unknown };
  };

  const visit = async (status: "DRAFT" | "COMPLETED") => {
    const appointmentId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() - (300 + slot) * HOUR);
    await inClinic((tx) => tx.appointment.create({ data: injected({
      id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
      scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
      arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
    }) }));
    const visitId = String(((await call("doctor", "POST", `/appointments/${appointmentId}/visit/draft`)).body as { id: string }).id);
    if (status === "COMPLETED") {
      await inClinic(async (tx) => {
        await tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date(start.getTime() + HOUR), diagnosis: "Viral URTI" } });
        await tx.appointment.update({ where: { id: appointmentId }, data: { status: "COMPLETED" } });
      });
    }
    return { visitId, path: `/appointments/${appointmentId}/visit/${visitId}/addenda` };
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
    tokens.doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    tokens.stranger = await issueAccessToken({ sub: other.userId, membershipId: other.membershipId, tenantId: other.tenantId, role: "DOCTOR" });
    for (const role of ["DOCTOR", "RECEPTIONIST"] as const) {
      const userId = await createTestUser();
      users.push(userId);
      const membershipId = randomUUID();
      await inClinic(async (tx) => {
        await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
        if (role === "DOCTOR") await tx.doctor.create({ data: injected({ membershipId, title: "Dr.", specialty: "Paediatrics", licenseNumber: `L-${randomUUID().slice(0, 8)}` }) });
      });
      tokens[role === "DOCTOR" ? "colleague" : "reception"] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
    }
    app = await NestFactory.create<NestExpressApplication>(AddendaTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const userId of users) await deleteTestUser(userId);
    await prisma.$disconnect();
  });

  test("a doctor adds an addendum to a completed visit: kept with author and time, listed under it, the visit's own text untouched", async () => {
    const { visitId, path } = await visit("COMPLETED");
    const added = await call("doctor", "POST", path, { body: "Culture came back negative; antibiotics stopped." });
    expect(added.status).toBe(201);
    const listed = (await call("doctor", "GET", path)).body as { body: string; authorName: string; createdAt: string }[];
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ body: "Culture came back negative; antibiotics stopped." });
    expect(typeof listed[0]!.authorName).toBe("string");
    expect(Number.isNaN(Date.parse(listed[0]!.createdAt))).toBe(false);
    const row = await inClinic((tx) => tx.visitAddendum.findFirstOrThrow({ where: { visitId }, select: { authorUserId: true, branchId: true } }));
    expect(row).toEqual({ authorUserId: clinic.userId, branchId: clinic.branchId });
    expect(await inClinic((tx) => tx.visit.findUniqueOrThrow({ where: { id: visitId }, select: { diagnosis: true, revision: true } }))).toMatchObject({ diagnosis: "Viral URTI" });
    expect(await inClinic((tx) => tx.auditLog.count({ where: { entityType: "visit_addenda", action: "CREATE" } }))).toBeGreaterThan(0);
  });

  test("each addendum is listed, oldest first; a doctor who may not read the visit may neither read nor add one", async () => {
    const { path } = await visit("COMPLETED");
    expect((await call("doctor", "POST", path, { body: "First." })).status).toBe(201);
    expect((await call("doctor", "POST", path, { body: "Second." })).status).toBe(201);
    expect(((await call("doctor", "GET", path)).body as { body: string }[]).map((a) => a.body)).toEqual(["First.", "Second."]);
    expect(await call("colleague", "GET", path)).toMatchObject({ status: 409, body: { code: "NOT_PRESENT" } });
    expect(await call("colleague", "POST", path, { body: "Not mine to add." })).toMatchObject({ status: 409, body: { code: "NOT_PRESENT" } });
  });

  test("a visit not yet completed takes no addendum, by the route or by a direct write", async () => {
    const { visitId, path } = await visit("DRAFT");
    expect(await call("doctor", "POST", path, { body: "Too early." })).toMatchObject({ status: 409, body: { code: "NOT_COMPLETED" } });
    const refused = await inClinic((tx) => tx.visitAddendum.create({ data: injected({ id: randomUUID(), visitId, authorUserId: clinic.userId, body: "Direct." }) }))
      .then(() => null, (error: { message?: string; meta?: unknown }) => `${error.message ?? ""} ${JSON.stringify(error.meta ?? null)}`);
    expect(refused).toMatch(/visit_addendum_on_completed_visit|an addendum is added only to a completed visit/);
  });

  test("an addendum is never edited or deleted: the database refuses both", async () => {
    const { visitId, path } = await visit("COMPLETED");
    await call("doctor", "POST", path, { body: "Kept." });
    const id = (await inClinic((tx) => tx.visitAddendum.findFirstOrThrow({ where: { visitId }, select: { id: true } }))).id;
    await expect(inClinic((tx) => tx.visitAddendum.update({ where: { id }, data: { body: "Changed." } }))).rejects.toThrow(/permission denied/);
    await expect(inClinic((tx) => tx.visitAddendum.delete({ where: { id } }))).rejects.toThrow(/permission denied/);
  });

  test("an empty addendum is refused, and reception and another clinic reach neither route", async () => {
    const { path } = await visit("COMPLETED");
    expect((await call("doctor", "POST", path, { body: "   " })).status).toBe(400);
    expect((await call("reception", "GET", path)).status).toBe(403);
    expect((await call("reception", "POST", path, { body: "x" })).status).toBe(403);
    expect((await call("stranger", "GET", path)).status).toBe(404);
    expect((await call("stranger", "POST", path, { body: "x" })).status).toBe(404);
  });
});
