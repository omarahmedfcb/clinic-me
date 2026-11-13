// Release F4 (TEMPLATES-DESIGN §6): correcting a completed visit's specialty section under the visit's own amendment rule.
// Within the window with a reason it writes one revision with the values replaced; the revisions table is append-only.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { VisitSectionsController } from "../../src/modules/clinical/visit-sections.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController, VisitSectionsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class SectionAmendTestModule {}

const HOUR = 3_600_000;

describe("release F4: correcting a completed visit's specialty section", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let token = "";
  let slot = 0;

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as Record<string, unknown> };
  };

  /** A visit with an internal medicine section holding `bmi: 10`, completed `hoursAgo` hours ago, the patient gone home. */
  const completedVisit = async (hoursAgo: number, values: Record<string, unknown> = { bmi: 10 }) => {
    const appointmentId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() - (100 + slot) * HOUR);
    await inClinic((tx) => tx.appointment.create({
      data: injected({
        id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
        arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
      }),
    }));
    const visitId = ((await call("POST", `/appointments/${appointmentId}/visit/draft`)).body as { id: string }).id;
    const base = `/appointments/${appointmentId}/visit/${visitId}/sections`;
    await call("POST", `${base}/open`);
    expect((await call("PUT", `${base}/INTERNAL_MEDICINE`, { values })).status).toBe(200);
    await inClinic(async (tx) => {
      await tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date(Date.now() - hoursAgo * HOUR) } });
      await tx.appointment.update({ where: { id: appointmentId }, data: { status: "COMPLETED" } });
    });
    return { visitId, base };
  };

  const revisionsOf = (visitId: string) => inClinic((tx) => tx.visitSpecialtySectionRevision.findMany({ where: { visitId } }));

  beforeAll(async () => {
    clinic = await seedClinic();
    await inClinic((tx) => tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "INTERNAL_MEDICINE", position: 1 }) }));
    token = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    app = await NestFactory.create<NestExpressApplication>(SectionAmendTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("within the window, the completing doctor corrects it with a reason: one revision keeps the values it replaced", async () => {
    const { visitId, base } = await completedVisit(2);
    const amended = await call("POST", `${base}/INTERNAL_MEDICINE/amend`, { values: { bmi: 11.5 }, reason: "Recalculated from the measured height" });
    expect(amended.status).toBe(201);
    expect(amended.body).toMatchObject({ values: { bmi: 11.5 }, revision: 1 });
    const trail = await revisionsOf(visitId);
    expect(trail.map((r) => ({ previousValues: r.previousValues, reason: r.reason, actor: r.actorUserId }))).toEqual([
      { previousValues: { bmi: 10 }, reason: "Recalculated from the measured height", actor: clinic.userId },
    ]);
    expect(((await call("GET", base)).body as unknown as { revisions: unknown[] }[])[0]?.revisions).toHaveLength(1);
  });

  test("a correction with no reason is refused, and nothing is written", async () => {
    const { visitId, base } = await completedVisit(2);
    const refused = await call("POST", `${base}/INTERNAL_MEDICINE/amend`, { values: { bmi: 12 }, reason: "   " });
    expect(refused).toMatchObject({ status: 422, body: { code: "REASON_REQUIRED" } });
    expect(await revisionsOf(visitId)).toEqual([]);
  });

  test("after the 24-hour window, with the patient not back, a correction is refused and nothing is written", async () => {
    const { visitId, base } = await completedVisit(25);
    const refused = await call("POST", `${base}/INTERNAL_MEDICINE/amend`, { values: { bmi: 12 }, reason: "Late correction" });
    expect(refused).toMatchObject({ status: 409, body: { code: "NOT_PRESENT" } });
    expect(await revisionsOf(visitId)).toEqual([]);
    const row = await inClinic((tx) => tx.visitSpecialtySection.findFirstOrThrow({ where: { visitId } }));
    expect(row.fieldValues).toEqual({ bmi: 10 });
  });

  test("a correction that changes nothing, or an empty section left empty, is not a revision", async () => {
    const same = await completedVisit(2);
    expect((await call("POST", `${same.base}/INTERNAL_MEDICINE/amend`, { values: { bmi: 10 }, reason: "Checked" })).body).toMatchObject({ revision: 0 });
    expect(await revisionsOf(same.visitId)).toEqual([]);
    const empty = await completedVisit(2, {});
    expect((await call("POST", `${empty.base}/INTERNAL_MEDICINE/amend`, { values: { smoking: "" }, reason: "Nothing to add" })).body).toMatchObject({ revision: 0, values: {} });
    expect(await revisionsOf(empty.visitId)).toEqual([]);
  });

  test("a correction is still checked against the section's own snapshot", async () => {
    const { base } = await completedVisit(2);
    expect(await call("POST", `${base}/INTERNAL_MEDICINE/amend`, { values: { lesion_site: "Scalp" }, reason: "Wrong section" }))
      .toMatchObject({ status: 422, body: { code: "UNKNOWN_SECTION_FIELD" } });
  });

  test("the revisions table refuses UPDATE and DELETE even for the table's owner: the trigger, not a missing grant", async () => {
    const { visitId, base } = await completedVisit(2);
    await call("POST", `${base}/INTERNAL_MEDICINE/amend`, { values: { bmi: 13 }, reason: "Append-only check" });
    const client = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await client.connect();
    try {
      // Bound to the clinic, so the row is visible even to a table owner without BYPASSRLS (the rls-ownership drill).
      await client.query("SELECT set_config('app.current_tenant_id', $1, false)", [clinic.tenantId]);
      expect((await client.query("SELECT count(*)::int AS n FROM visit_specialty_section_revisions WHERE visit_id = $1", [visitId])).rows[0]).toEqual({ n: 1 });
      await expect(client.query("UPDATE visit_specialty_section_revisions SET reason = 'x' WHERE visit_id = $1", [visitId])).rejects.toThrow(/append-only/);
      await expect(client.query("DELETE FROM visit_specialty_section_revisions WHERE visit_id = $1", [visitId])).rejects.toThrow(/append-only/);
    } finally {
      await client.end();
    }
  });
});
