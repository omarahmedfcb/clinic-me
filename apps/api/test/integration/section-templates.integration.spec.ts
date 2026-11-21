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
import { isChartComponent } from "../../src/modules/section-templates/chart-components.ts";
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

  test("the twelve specialties each have version 1, with the approved number of fields", async () => {
    const rows = await prisma.specialtyTemplate.findMany({ where: { version: 1 } });
    const counts = Object.fromEntries(rows.map((row) => [row.code, (row.fields as unknown[]).length]));
    // NUTRITION joined 2026-11-18 (CHARTS-DESIGN §13.6) with three fields; its measurements and plan live in the nutrition record.
    expect(counts).toEqual({
      DERMATOLOGY: 8, PAEDIATRICS: 7, INTERNAL_MEDICINE: 7, FAMILY_MEDICINE: 6, OBGYN: 10, OPHTHALMOLOGY: 9,
      ENT: 7, ORTHOPAEDICS: 8, CARDIOLOGY: 7, DENTISTRY: 8, PHYSIOTHERAPY: 7, NUTRITION: 3,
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

  describe("charts D0: version 2 and adopting it (CHARTS-DESIGN §3, Q15)", () => {
    const v1CopyOf = async (code: string, position: number, hide: string) => {
      const v1 = await prisma.specialtyTemplate.findUniqueOrThrow({ where: { code_version: { code, version: 1 } } });
      const fields = [
        ...(v1.fields as Array<{ key: string }>).map((field) => ({ ...field, source: "default", hidden: field.key === hide })),
        { key: `own_${code.toLowerCase()}`, label: "Own note", type: "text", source: "own", hidden: false },
      ];
      return withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
        await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code, position }) });
        return tx.doctorSectionTemplate.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code, basedOnVersion: 1, fields }) });
      });
    };
    let dental: { id: string };
    let paeds: { id: string };
    beforeAll(async () => {
      dental = await v1CopyOf("DENTISTRY", 2, "radiographs");
      paeds = await v1CopyOf("PAEDIATRICS", 3, "informant");
    });

    test("every chart field in every template names a listed component and version", async () => {
      const rows = await prisma.specialtyTemplate.findMany();
      const charts = rows.flatMap((row) => (row.fields as Array<{ type: string; component?: string; componentVersion?: number }>).filter((field) => field.type === "chart"));
      // Two odontograms since 2026-11-21: DENTISTRY v3 is v2's fields with vitals hidden.
      expect(charts.map((field) => field.component).sort()).toEqual(["growth", "odontogram", "odontogram"]);
      for (const field of charts) expect(isChartComponent(field.component, field.componentVersion)).toBe(true);
    });

    test("every field a version removes has a note in English and Arabic, and no note names a field still there", async () => {
      const rows = await prisma.specialtyTemplate.findMany({ orderBy: [{ code: "asc" }, { version: "asc" }] });
      const keysOf = (fields: unknown) => (fields as Array<{ key: string }>).map((field) => field.key);
      const found: string[] = [];
      for (const row of rows) {
        const earlier = rows.filter((other) => other.code === row.code && other.version < row.version).flatMap((other) => keysOf(other.fields));
        const removed = [...new Set(earlier)].filter((key) => !keysOf(row.fields).includes(key));
        const notes = row.removalNotes as Record<string, { en?: unknown; ar?: unknown }>;
        expect(Object.keys(notes).sort()).toEqual([...removed].sort());
        for (const key of removed) expect([typeof notes[key]?.en, typeof notes[key]?.ar]).toEqual(["string", "string"]);
        found.push(...removed.map((key) => `${row.code}.${key}`));
      }
      // DENTISTRY.teeth_involved twice since 2026-11-21: v3 carries v2's note forward, as every later version must.
      expect(found.sort()).toEqual(["DENTISTRY.teeth_involved", "DENTISTRY.teeth_involved",
        "OBGYN.abortions", "OBGYN.edd", "OBGYN.foetal_heart", "OBGYN.fundal_height", "OBGYN.gestational_age", "OBGYN.gravida", "OBGYN.lmp", "OBGYN.para",
        "OPHTHALMOLOGY.iop_left", "OPHTHALMOLOGY.iop_right", "OPHTHALMOLOGY.refraction_left", "OPHTHALMOLOGY.refraction_right",
        "OPHTHALMOLOGY.visual_acuity_left", "OPHTHALMOLOGY.visual_acuity_right",
        "PAEDIATRICS.growth_chart", "PAEDIATRICS.head_circumference", "PAEDIATRICS.head_circumference", "PAEDIATRICS.height", "PAEDIATRICS.height", "PAEDIATRICS.weight", "PAEDIATRICS.weight"]);
    });

    test("DENTISTRY v2 drops the typed FDI field: the chart replaces it", async () => {
      const v2 = await prisma.specialtyTemplate.findUniqueOrThrow({ where: { code_version: { code: "DENTISTRY", version: 2 } } });
      expect((v2.fields as Array<{ key: string }>).map((field) => field.key)).not.toContain("teeth_involved");
    });

    test("PAEDIATRICS v2 no longer asks for the numbers vitals records", async () => {
      const v2 = await prisma.specialtyTemplate.findUniqueOrThrow({ where: { code_version: { code: "PAEDIATRICS", version: 2 } } });
      const keys = (v2.fields as Array<{ key: string }>).map((field) => field.key);
      expect(keys).toEqual(["growth_chart", "feeding", "vaccination_up_to_date", "developmental_concerns", "informant"]);
    });

    test("the list shows a v1 copy beside the latest version", async () => {
      const views = (await request("/me/section-templates", doctorToken)).body as Array<{ code: string; latestVersion: number; copy: { basedOnVersion: number } | null }>;
      // Latest 3 since 2026-11-21 (vitals hidden), offered with the change named.
      expect(views.find((view) => view.code === "DENTISTRY")).toMatchObject({ latestVersion: 3, latestShowVitals: false, copy: { basedOnVersion: 1, showVitals: true } });
    });

    test("adopting DENTISTRY's latest (v3, v2's fields) adds the chart first and keeps the doctor's hide and own field; adopting again changes nothing", async () => {
      const adopted = await request(`/section-templates/${dental.id}/adopt`, doctorToken, { method: "POST" });
      expect(adopted.status).toBe(201);
      const copy = adopted.body as CopyBody;
      expect(copy.basedOnVersion).toBe(3);
      expect(copy.fields[0]).toMatchObject({ key: "dental_chart", source: "default", hidden: false });
      expect(copy.fields.find((field) => field.key === "radiographs")?.hidden).toBe(true);
      expect(copy.fields.at(-1)).toMatchObject({ key: "own_dentistry", source: "own" });
      expect((await request(`/section-templates/${dental.id}/adopt`, doctorToken, { method: "POST" })).body).toEqual(copy);
    });

    test("adopting PAEDIATRICS v3 drops weight, height, head circumference and the deferred growth chart", async () => {
      const copy = (await request(`/section-templates/${paeds.id}/adopt`, doctorToken, { method: "POST" })).body as CopyBody;
      expect(copy.basedOnVersion).toBe(3);
      expect(copy.fields.map((field) => field.key)).toEqual(["feeding", "vaccination_up_to_date", "developmental_concerns", "informant", "own_paediatrics"]);
      expect(copy.fields.find((field) => field.key === "informant")?.hidden).toBe(true);
    });

    test("another doctor adopting this copy is a 404", async () => {
      expect((await request(`/section-templates/${dental.id}/adopt`, colleagueToken, { method: "POST" })).status).toBe(404);
    });

    test("a copy cannot move back to version 1, even with the service bypassed", async () => {
      const v1 = await prisma.specialtyTemplate.findUniqueOrThrow({ where: { code_version: { code: "DENTISTRY", version: 1 } } });
      const fields = (v1.fields as object[]).map((field) => ({ ...field, source: "default", hidden: false }));
      await expect(
        withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.update({ where: { id: dental.id }, data: { basedOnVersion: 1, fields } })),
      ).rejects.toThrow(/cannot move back to version 1/);
    });

    test("an own chart field is refused at the route and by the database", async () => {
      const stored = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.findUniqueOrThrow({ where: { id: dental.id } }));
      const keep = (stored.fields as Array<{ key: string; source: string }>).filter((field) => field.source === "default").map((field) => ({ key: field.key }));
      const routed = await request(`/section-templates/${dental.id}`, doctorToken, { method: "PATCH", body: { fields: [...keep, { label: "My chart", type: "chart" }] } });
      expect(routed.status).toBe(400);
      const own = [...(stored.fields as object[]), { key: "own_chart", label: "My chart", type: "chart", component: "odontogram", componentVersion: 1, source: "own", hidden: false }];
      await expect(
        withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.doctorSectionTemplate.update({ where: { id: dental.id }, data: { fields: own } })),
      ).rejects.toThrow(/own field own_chart cannot be a chart/);
    });
  });
});
