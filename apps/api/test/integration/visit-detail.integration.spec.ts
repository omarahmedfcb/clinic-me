import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { AttachmentsController } from "../../src/modules/attachments/attachments.controller.ts";
import { LocalFilesystemStorageProvider } from "../../src/modules/attachments/storage/local-filesystem.provider.ts";
import { STORAGE_PROVIDER } from "../../src/modules/attachments/storage/storage-provider.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { VisitsController } from "../../src/modules/visits/visits.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import {
  actorFor,
  createTestUser,
  seedClinic,
  teardownClinic,
  type ClinicFixture,
} from "./fixtures.ts";

/**
 * `GET /visits/:id` — `PHASE-4.md` Q18.
 *
 * The route exists so a doctor can open a past visit from history, which is exactly the case the
 * Level 2 presence rule refuses. So the tests that matter are the ones about *who* may open *which*
 * visit, and they are written against a patient who is deliberately **not** present.
 *
 * `AttachmentsController` is mounted alongside because attachments render on this screen: the visit
 * payload has to carry them, and a fixture that filed them through anything but the real upload
 * route would be proving something about the fixture.
 */

let storageRoot = "";

@Module({
  controllers: [VisitsController, AttachmentsController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor },
    { provide: STORAGE_PROVIDER, useFactory: () => new LocalFilesystemStorageProvider(storageRoot) },
  ],
})
class VisitDetailTestModule {}

const PDF_BYTES = Buffer.from("%PDF-1.7\nvisit detail fixture\n");

/** Distinctive strings — if one appears where it should not, it came from this visit row. */
const SENTINELS = {
  examination: "SENTINEL-EXAM-chest-clear-on-auscultation",
  diagnosis: "SENTINEL-DX-acute-sinusitis",
  doctorNotes: "SENTINEL-NOTES-discussed-prognosis-at-length",
  treatmentPlan: "SENTINEL-PLAN-amoxicillin-seven-days",
  medicalHistory: "SENTINEL-HX-asthma-since-childhood",
};

describe("GET /visits/:id", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let clinic: ClinicFixture;
  let otherClinic: ClinicFixture;

  let doctorToken: string;
  let receptionToken: string;
  let otherTenantDoctorToken: string;

  /** The visit the fixture doctor authored, on a patient who is NOT present. */
  let visitId = "";
  let appointmentId = "";

  const get = async (path: string, token: string): Promise<Response> =>
    fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}` } });

  /** A second doctor in the same tenant, unrelated to the fixture patient. */
  const otherDoctor = async (): Promise<{ token: string; doctorId: string }> => {
    const userId = await createTestUser();
    let membershipId = "";
    let doctorId = "";
    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      membershipId = randomUUID();
      await tx.membership.create({
        data: injected({ id: membershipId, userId, role: "DOCTOR", status: "ACTIVE" }),
      });
      doctorId = randomUUID();
      await tx.doctor.create({
        data: injected({
          id: doctorId,
          membershipId,
          specialty: "General",
          licenseNumber: `LIC-${doctorId.replace(/-/g, "").slice(0, 8)}`,
          title: "Dr.",
        }),
      });
    });
    const token = await issueAccessToken({
      sub: userId,
      membershipId,
      tenantId: clinic.tenantId,
      role: "DOCTOR",
    });
    return { token, doctorId };
  };

  beforeAll(async () => {
    storageRoot = await mkdtemp(join(tmpdir(), "clinic-os-visit-detail-"));
    clinic = await seedClinic();
    otherClinic = await seedClinic();

    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      appointmentId = randomUUID();
      // A month ago and COMPLETED. The patient is emphatically not present -- which is the whole
      // point: under the old Level 2 rule this visit would be unreachable.
      const past = new Date(Date.now() - 30 * 24 * 60 * 60_000);
      await tx.appointment.create({
        data: injected({
          id: appointmentId,
          patientId: clinic.patientId,
          doctorId: clinic.doctorId,
          serviceId: clinic.serviceId,
          scheduledStart: past,
          scheduledEnd: new Date(past.getTime() + 20 * 60_000),
          status: "COMPLETED",
          source: "RECEPTION",
          createdBy: clinic.userId,
          updatedBy: clinic.userId,
        }),
      });

      visitId = randomUUID();
      await tx.visit.create({
        data: injected({
          id: visitId,
          patientId: clinic.patientId,
          doctorId: clinic.doctorId,
          appointmentId,
          complaint: "صداع مستمر",
          medicalHistory: SENTINELS.medicalHistory,
          examination: SENTINELS.examination,
          diagnosis: SENTINELS.diagnosis,
          treatmentPlan: SENTINELS.treatmentPlan,
          doctorNotes: SENTINELS.doctorNotes,
          followUpDate: new Date("2026-10-01"),
          followUpIntervalDays: 14,
          status: "COMPLETED",
          createdBy: clinic.userId,
        }),
      });
    });

    const receptionUserId = await createTestUser();
    let receptionMembershipId = "";
    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      receptionMembershipId = randomUUID();
      await tx.membership.create({
        data: injected({
          id: receptionMembershipId,
          userId: receptionUserId,
          role: "RECEPTIONIST",
          status: "ACTIVE",
        }),
      });
    });

    doctorToken = await issueAccessToken({
      sub: clinic.userId,
      membershipId: clinic.membershipId,
      tenantId: clinic.tenantId,
      role: "DOCTOR",
    });
    receptionToken = await issueAccessToken({
      sub: receptionUserId,
      membershipId: receptionMembershipId,
      tenantId: clinic.tenantId,
      role: "RECEPTIONIST",
    });
    otherTenantDoctorToken = await issueAccessToken({
      sub: otherClinic.userId,
      membershipId: otherClinic.membershipId,
      tenantId: otherClinic.tenantId,
      role: "DOCTOR",
    });

    app = await NestFactory.create<NestExpressApplication>(VisitDetailTestModule, { logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (app !== undefined) await app.close();
    await teardownClinic(clinic);
    await teardownClinic(otherClinic);
    await prisma.$disconnect();
    await rm(storageRoot, { recursive: true, force: true });
  });

  describe("the author", () => {
    test("opens their own past visit with the patient long gone", async () => {
      // The case Q18 exists for. Under `own patient && PRESENT` this is a refusal.
      const response = await get(`/visits/${visitId}`, doctorToken);
      expect(response.status).toBe(200);

      const visit = (await response.json()) as Record<string, unknown>;
      expect(visit).toMatchObject({
        id: visitId,
        patientId: clinic.patientId,
        doctorId: clinic.doctorId,
        appointmentId,
        status: "COMPLETED",
        complaint: "صداع مستمر",
        medicalHistory: SENTINELS.medicalHistory,
        examination: SENTINELS.examination,
        diagnosis: SENTINELS.diagnosis,
        treatmentPlan: SENTINELS.treatmentPlan,
        doctorNotes: SENTINELS.doctorNotes,
        followUpIntervalDays: 14,
        authoredByCaller: true,
      });
    });

    test("every clinical field is present — the payload is the full record, not a summary", async () => {
      const text = await (await get(`/visits/${visitId}`, doctorToken)).text();
      for (const sentinel of Object.values(SENTINELS)) {
        expect(text).toContain(sentinel);
      }
    });

    test("reading your own visit writes no READ_SENSITIVE row", async () => {
      const before = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.auditLog.count({ where: { action: "READ_SENSITIVE", entityId: clinic.patientId } }),
      );
      await get(`/visits/${visitId}`, doctorToken);
      const after = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.auditLog.count({ where: { action: "READ_SENSITIVE", entityId: clinic.patientId } }),
      );
      // Recording the ordinary act the system exists for would bury the reads that matter.
      expect(after).toBe(before);
    });
  });

  describe("a colleague", () => {
    test("is refused a visit they did not author on a patient not in their care", async () => {
      const { token } = await otherDoctor();
      const response = await get(`/visits/${visitId}`, token);

      expect(response.status).toBe(403);
      const body = (await response.json()) as { reason: string };
      expect(body.reason).toBe("NOT_PERMITTED");
    });

    test("the refusal leaks no clinical content", async () => {
      const { token } = await otherDoctor();
      const text = await (await get(`/visits/${visitId}`, token)).text();
      for (const sentinel of Object.values(SENTINELS)) {
        expect(text).not.toContain(sentinel);
      }
    });

    test("may read it while the patient is present with them, and it is audited", async () => {
      const { token, doctorId } = await otherDoctor();

      // Give the colleague a live appointment with this patient -- the Level 2 door, unchanged.
      await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
        const now = new Date();
        await tx.appointment.create({
          data: injected({
            id: randomUUID(),
            patientId: clinic.patientId,
            doctorId,
            serviceId: clinic.serviceId,
            scheduledStart: now,
            scheduledEnd: new Date(now.getTime() + 20 * 60_000),
            status: "IN_CONSULTATION",
            source: "RECEPTION",
            arrivedAt: now,
            waitingStartedAt: now,
            consultationStartedAt: now,
            createdBy: clinic.userId,
            updatedBy: clinic.userId,
          }),
        });
      });

      const before = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.auditLog.count({ where: { action: "READ_SENSITIVE", entityId: clinic.patientId } }),
      );

      const response = await get(`/visits/${visitId}`, token);
      expect(response.status).toBe(200);
      const visit = (await response.json()) as { authoredByCaller: boolean; diagnosis: string };
      expect(visit.authoredByCaller).toBe(false);
      expect(visit.diagnosis).toBe(SENTINELS.diagnosis);

      const after = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.auditLog.count({ where: { action: "READ_SENSITIVE", entityId: clinic.patientId } }),
      );
      // A cross-doctor read that was served is a cross-doctor read that was recorded.
      expect(after).toBe(before + 1);
    });
  });

  describe("the boundaries", () => {
    /** `PHASE-4.md` Q13: a route returning clinical content owes a 403-at-the-guard test. */
    test("a reception token is refused at the guard", async () => {
      const response = await get(`/visits/${visitId}`, receptionToken);
      expect(response.status).toBe(403);
      const text = await response.text();
      for (const sentinel of Object.values(SENTINELS)) {
        expect(text).not.toContain(sentinel);
      }
    });

    test("another tenant's visit is 404, not 403", async () => {
      // 403 would confirm the record exists (CLAUDE.md).
      const response = await get(`/visits/${visitId}`, otherTenantDoctorToken);
      expect(response.status).toBe(404);
    });

    test("a visit that never existed is 404", async () => {
      const response = await get(`/visits/${randomUUID()}`, doctorToken);
      expect(response.status).toBe(404);
    });

    test("a malformed id is refused before anything is looked up", async () => {
      const response = await get(`/visits/not-a-uuid`, doctorToken);
      expect(response.status).toBe(400);
    });
  });

  describe("attachments render on this screen, so the payload carries them", () => {
    test("attachments filed against the visit come back as metadata", async () => {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(PDF_BYTES)], { type: "application/pdf" }), "تحليل.pdf");
      form.append("category", "LAB");
      form.append("visitId", visitId);

      const uploaded = await fetch(`${baseUrl}/patients/${clinic.patientId}/attachments`, {
        method: "POST",
        headers: { authorization: `Bearer ${doctorToken}` },
        body: form,
      });
      expect(uploaded.status).toBe(201);

      const response = await get(`/visits/${visitId}`, doctorToken);
      const visit = (await response.json()) as {
        attachments: { id: string; fileName: string; mimeType: string; sizeBytes: number }[];
      };

      expect(visit.attachments).toHaveLength(1);
      expect(visit.attachments[0]).toMatchObject({
        fileName: "تحليل.pdf",
        mimeType: "application/pdf",
        sizeBytes: PDF_BYTES.byteLength,
      });
    });

    test("the payload carries no bytes and no storage key", async () => {
      const text = await (await get(`/visits/${visitId}`, doctorToken)).text();
      expect(text).not.toContain("storageKey");
      expect(text).not.toContain("%PDF");
      expect(text).not.toContain(storageRoot);
    });

    test("an attachment on a different visit does not appear here", async () => {
      // Scoping, proven rather than assumed: a second visit for the same patient, with its own
      // attachment, must not bleed into this one.
      let otherVisitId = "";
      await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
        const past = new Date(Date.now() - 60 * 24 * 60 * 60_000);
        const otherAppointmentId = randomUUID();
        await tx.appointment.create({
          data: injected({
            id: otherAppointmentId,
            patientId: clinic.patientId,
            doctorId: clinic.doctorId,
            serviceId: clinic.serviceId,
            scheduledStart: past,
            scheduledEnd: new Date(past.getTime() + 20 * 60_000),
            status: "COMPLETED",
            source: "RECEPTION",
            createdBy: clinic.userId,
            updatedBy: clinic.userId,
          }),
        });
        otherVisitId = randomUUID();
        await tx.visit.create({
          data: injected({
            id: otherVisitId,
            patientId: clinic.patientId,
            doctorId: clinic.doctorId,
            appointmentId: otherAppointmentId,
            complaint: "زيارة أخرى",
            status: "COMPLETED",
            createdBy: clinic.userId,
          }),
        });
      });

      // Two attachments on the older visit, one on the newer -- unequal counts, so a query that
      // returned the wrong visit's rows could not pass by coincidence.
      for (const name of ["أشعة-١.pdf", "أشعة-٢.pdf"]) {
        const form = new FormData();
        form.append("file", new Blob([new Uint8Array(PDF_BYTES)], { type: "application/pdf" }), name);
        form.append("category", "IMAGING");
        form.append("visitId", otherVisitId);
        const response = await fetch(`${baseUrl}/patients/${clinic.patientId}/attachments`, {
          method: "POST",
          headers: { authorization: `Bearer ${doctorToken}` },
          body: form,
        });
        expect(response.status).toBe(201);
      }

      const first = (await (await get(`/visits/${visitId}`, doctorToken)).json()) as {
        attachments: unknown[];
      };
      const second = (await (await get(`/visits/${otherVisitId}`, doctorToken)).json()) as {
        attachments: unknown[];
      };

      expect(first.attachments).toHaveLength(1);
      expect(second.attachments).toHaveLength(2);
    });
  });
});
