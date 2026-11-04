// Release F2 (TEMPLATES-DESIGN §4–5): the eleven default templates, and a doctor editing only their own copy.
// The rename refusal is asserted twice: at the route, and in the database with the service bypassed.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { SectionTemplatesController } from "../../src/modules/section-templates/section-templates.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [SectionTemplatesController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class SectionTemplatesTestModule {}

interface CopyBody {
  id: string;
  basedOnVersion: number;
  fields: Array<{ key: string; label: string; source: string; hidden: boolean }>;
}

describe("release F2: specialty templates and the doctor's own copy", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let clinic: ClinicFixture;
  let otherClinic: ClinicFixture;
  let doctorToken: string;
  let colleagueToken: string;
  let receptionToken: string;
  let otherClinicDoctorToken: string;

  const request = async (path: string, token: string, init?: { method: string; body?: unknown }) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: init?.method ?? "GET",
      headers: { authorization: `Bearer ${token}`, ...(init?.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as unknown };
  };

  const giveSpecialty = async (fixture: ClinicFixture, doctorId: string, code: string) =>
    withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) =>
      tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId, code, position: 1 }) }),
    );

  const member = async (role: "DOCTOR" | "RECEPTIONIST", withDoctor: boolean): Promise<string> => {
    const userId = await createTestUser();
    const membershipId = randomUUID();
    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (withDoctor) {
        const doctorId = randomUUID();
        await tx.doctor.create({ data: injected({ id: doctorId, membershipId, specialty: "Dermatology", licenseNumber: `LIC-${doctorId.slice(0, 8)}`, title: "Dr." }) });
        await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId, code: "DERMATOLOGY", position: 1 }) });
      }
    });
    return issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
  };

  const tokenFor = (fixture: ClinicFixture) =>
    issueAccessToken({ sub: fixture.userId, membershipId: fixture.membershipId, tenantId: fixture.tenantId, role: "DOCTOR" });

  beforeAll(async () => {
    clinic = await seedClinic();
    otherClinic = await seedClinic();
    await giveSpecialty(clinic, clinic.doctorId, "DERMATOLOGY");
    await giveSpecialty(otherClinic, otherClinic.doctorId, "DERMATOLOGY");
    doctorToken = await tokenFor(clinic);
    otherClinicDoctorToken = await tokenFor(otherClinic);
    colleagueToken = await member("DOCTOR", true);
    receptionToken = await member("RECEPTIONIST", false);

    app = await NestFactory.create<NestExpressApplication>(SectionTemplatesTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.init();
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (app !== undefined) await app.close();
    await teardownClinic(clinic);
    await teardownClinic(otherClinic);
    await prisma.$disconnect();
  });

  test("the eleven specialties each have version 1, with the approved number of fields", async () => {
    const rows = await prisma.specialtyTemplate.findMany({ where: { version: 1 } });
    const counts = Object.fromEntries(rows.map((row) => [row.code, (row.fields as unknown[]).length]));
    expect(counts).toEqual({
      DERMATOLOGY: 8, PAEDIATRICS: 7, INTERNAL_MEDICINE: 7, FAMILY_MEDICINE: 6, OBGYN: 10, OPHTHALMOLOGY: 9,
      ENT: 7, ORTHOPAEDICS: 8, CARDIOLOGY: 7, DENTISTRY: 8, PHYSIOTHERAPY: 7,
    });
  });

  test("the list offers the defaults before first use, then the copy", async () => {
    const before = await request("/me/section-templates", doctorToken);
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject([{ code: "DERMATOLOGY", position: 1, latestVersion: 1, copy: null }]);

    const created = await request("/me/section-templates", doctorToken, { method: "POST", body: { code: "DERMATOLOGY" } });
    expect(created.status).toBe(201);
    const copy = created.body as CopyBody;
    expect(copy.basedOnVersion).toBe(1);
    expect(copy.fields.every((field) => field.source === "default" && !field.hidden)).toBe(true);

    const again = await request("/me/section-templates", doctorToken, { method: "POST", body: { code: "DERMATOLOGY" } });
    expect((again.body as CopyBody).id).toBe(copy.id);
  });

  test("a specialty the doctor does not have is a 404", async () => {
    const response = await request("/me/section-templates", doctorToken, { method: "POST", body: { code: "CARDIOLOGY" } });
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: "NOT_FOUND", params: { resource: "sectionTemplate" } });
  });

  describe("editing", () => {
    let copy: CopyBody;
    beforeAll(async () => {
      copy = (await request("/me/section-templates", doctorToken, { method: "POST", body: { code: "DERMATOLOGY" } })).body as CopyBody;
    });

    test("the doctor hides, reorders and adds their own", async () => {
      const edits = [...copy.fields].reverse().map((field) => ({ key: field.key, hidden: field.key === "itch" }));
      const response = await request(`/section-templates/${copy.id}`, doctorToken, {
        method: "PATCH",
        body: { fields: [...edits, { label: "Scalp involved", type: "yesno" }] },
      });
      expect(response.status).toBe(200);
      const saved = response.body as CopyBody;
      expect(saved.fields[0]?.key).toBe("photos_taken");
      expect(saved.fields.find((field) => field.key === "itch")?.hidden).toBe(true);
      expect(saved.fields.at(-1)).toMatchObject({ label: "Scalp involved", source: "own" });
    });

    test("another doctor in the same clinic editing this copy is a 404", async () => {
      const response = await request(`/section-templates/${copy.id}`, colleagueToken, {
        method: "PATCH",
        body: { fields: copy.fields.map((field) => ({ key: field.key, hidden: true })) },
      });
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: "NOT_FOUND", params: { resource: "sectionTemplate" } });
    });

    test("a doctor in another clinic editing this copy is a 404", async () => {
      const response = await request(`/section-templates/${copy.id}`, otherClinicDoctorToken, {
        method: "PATCH",
        body: { fields: copy.fields.map((field) => ({ key: field.key })) },
      });
      expect(response.status).toBe(404);
    });

    test("reception cannot reach the routes at all", async () => {
      expect((await request("/me/section-templates", receptionToken)).status).toBe(403);
    });

    test.each([["Arabic", "فروة الرأس"], ["punctuation", "Scalp-involved"], ["accented", "Café au lait"]])(
      "an own field label with %s characters is refused with LABEL_NOT_LATIN",
      async (_kind, label) => {
        const fields = [...copy.fields.map((field) => ({ key: field.key })), { label, type: "yesno" }];
        const response = await request(`/section-templates/${copy.id}`, doctorToken, { method: "PATCH", body: { fields } });
        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: "LABEL_NOT_LATIN" });
      },
    );

    test("renaming a default field is refused at the route, naming the field", async () => {
      const fields = copy.fields.map((field) => (field.key === "lesion_site" ? { key: field.key, label: "Site of lesion" } : { key: field.key }));
      const response = await request(`/section-templates/${copy.id}`, doctorToken, { method: "PATCH", body: { fields } });
      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: "DEFAULT_FIELD_FIXED", params: { name: "lesion_site" } });
    });

    test("renaming a default field is refused by the database when the service is bypassed", async () => {
      const stored = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.findUniqueOrThrow({ where: { id: copy.id } }));
      const renamed = (stored.fields as Array<{ key: string; label: string }>).map((field) =>
        field.key === "lesion_site" ? { ...field, label: "Site of lesion" } : field,
      );
      await expect(
        withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.update({ where: { id: copy.id }, data: { fields: renamed } })),
      ).rejects.toThrow(/default field lesion_site differs from version 1/);
    });

    test("removing a default field is refused by the database when the service is bypassed", async () => {
      const stored = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.findUniqueOrThrow({ where: { id: copy.id } }));
      const fewer = (stored.fields as Array<{ key: string }>).filter((field) => field.key !== "itch");
      await expect(
        withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.update({ where: { id: copy.id }, data: { fields: fewer } })),
      ).rejects.toThrow(/a default field of version 1 is missing/);
    });
  });

  test("the application cannot change a default template", async () => {
    await expect(
      withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.specialtyTemplate.update({ where: { code_version: { code: "DERMATOLOGY", version: 1 } }, data: { fields: [] } }),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
