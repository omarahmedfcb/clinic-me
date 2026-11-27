// Release F3 (TEMPLATES-DESIGN §6–7): a visit's specialty sections. Opened once from the doctor's copy or the default, the
// snapshot never changes; values are checked against the snapshot alone; reception is refused at the route.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Client } from "pg";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { VisitSectionsController } from "../../src/modules/clinical/visit-sections.controller.ts";
import { adoptLatestSectionTemplate, createOwnSectionTemplate, updateOwnSectionTemplate } from "../../src/modules/section-templates/section-templates.service.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController, VisitSectionsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class VisitSectionsTestModule {}

interface SectionBody {
  id: string;
  code: string;
  basedOnVersion: number;
  fields: Array<{ key: string; label: string; type: string; source: string }>;
  values: Record<string, unknown>;
}

describe("release F3: specialty sections on a visit", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctorToken = "";
  let receptionToken = "";
  let slot = 0;

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, token: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as unknown };
  };

  const setSpecialties = async (codes: string[]) =>
    inClinic(async (tx) => {
      await tx.doctorSpecialty.deleteMany({ where: { doctorId: clinic.doctorId } });
      for (const [index, code] of codes.entries()) {
        await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code, position: index + 1 }) });
      }
    });

  /** A patient in consultation with the fixture's doctor, and that doctor's draft on it. */
  const draft = async (): Promise<{ appointmentId: string; visitId: string; base: string }> => {
    const appointmentId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() + slot * 30 * 60_000);
    await inClinic((tx) => tx.appointment.create({
      data: injected({
        id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
        arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
      }),
    }));
    const opened = await call("POST", `/appointments/${appointmentId}/visit/draft`, doctorToken);
    expect(opened.status).toBe(201);
    const visitId = (opened.body as { id: string }).id;
    return { appointmentId, visitId, base: `/appointments/${appointmentId}/visit/${visitId}/sections` };
  };

  const sectionCaller = () => ({ tenantId: clinic.tenantId, membershipId: clinic.membershipId, actor: actorFor(clinic.userId) });
  type StoredField = { key: string; source: string; hidden: boolean; label: string; type: "text" | "long" };
  const addToCopy = async (copyId: string, label: string) => {
    const copy = await inClinic((tx) => tx.doctorSectionTemplate.findUniqueOrThrow({ where: { id: copyId } }));
    const kept = (copy.fields as StoredField[]).map((f) => (f.source === "own" ? { key: f.key, label: f.label, type: f.type, hidden: f.hidden } : { key: f.key, hidden: f.hidden }));
    const edited = await updateOwnSectionTemplate(sectionCaller(), copyId, [...kept, { label, type: "text" }]);
    if (!edited.ok) throw new Error(`copy not edited: ${edited.code}`);
    return edited.copy.fields.find((f) => f.label === label)?.key as string;
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    const receptionUser = await createTestUser();
    const receptionMembership = randomUUID();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: receptionMembership, userId: receptionUser, role: "RECEPTIONIST", status: "ACTIVE" }) }));
    receptionToken = await issueAccessToken({ sub: receptionUser, membershipId: receptionMembership, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(VisitSectionsTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("a doctor with no specialty gets no section", async () => {
    await setSpecialties([]);
    const { base } = await draft();
    const opened = await call("POST", `${base}/open`, doctorToken);
    expect(opened).toEqual({ status: 201, body: [] });
  });

  test("with no copy of their own, the section is the vendor default, one per specialty in the profile's order", async () => {
    await setSpecialties(["PAEDIATRICS", "DERMATOLOGY"]);
    const { base } = await draft();
    const sections = (await call("POST", `${base}/open`, doctorToken)).body as SectionBody[];
    expect(sections.map((s) => s.code)).toEqual(["PAEDIATRICS", "DERMATOLOGY"]);
    const derm = sections[1] as SectionBody;
    expect(derm.basedOnVersion).toBe(1);
    expect(derm.fields.map((f) => f.key)).toEqual(["lesion_site", "morphology", "distribution", "duration", "itch", "fitzpatrick_type", "previous_treatment", "photos_taken"]);
    expect(derm.values).toEqual({});
    // Ruled 2026-11-26: each field carries its Arabic label and each choice its Arabic, for an Arabic screen to show alone.
    expect((derm.fields[0] as unknown as { label: string; labelAr: string | null })).toMatchObject({ label: "Lesion site", labelAr: "موضع الآفة" });
    expect((derm.fields[2] as unknown as { choicesAr: string[] }).choicesAr).toEqual(["موضعي", "منتشر", "متماثل", "على مسار عصب جلدي"]);
  });

  describe("with the doctor's own copy", () => {
    let copyId = "";
    beforeAll(async () => {
      await setSpecialties(["DERMATOLOGY"]);
      const created = await createOwnSectionTemplate(sectionCaller(), "DERMATOLOGY");
      if (!created.ok) throw new Error("no copy");
      copyId = created.copy.id;
      const edits = created.copy.fields.map((f) => ({ key: f.key, hidden: f.key === "photos_taken" }));
      const updated = await updateOwnSectionTemplate(sectionCaller(), copyId, [...edits, { label: "Dermoscopy", type: "long" }]);
      if (!updated.ok) throw new Error("copy not edited");
    });

    test("the section is the copy: a hidden field is not offered, an own field is", async () => {
      const { base } = await draft();
      const [section] = (await call("POST", `${base}/open`, doctorToken)).body as SectionBody[];
      expect(section?.fields.some((f) => f.key === "photos_taken")).toBe(false);
      expect(section?.fields.at(-1)).toMatchObject({ label: "Dermoscopy", source: "own" });
      // A doctor's own field is labelled in Latin by the doctor (ruled 2026-11-03), so it has no Arabic label to show.
      expect((section?.fields.at(-1) as unknown as { labelAr: string | null }).labelAr).toBeNull();
    });

    test("opening again returns the snapshot already taken, even after the copy changed, and never a second row", async () => {
      const { visitId, base } = await draft();
      const [first] = (await call("POST", `${base}/open`, doctorToken)).body as SectionBody[];
      await addToCopy(copyId, "Late addition");
      const [second] = (await call("POST", `${base}/open`, doctorToken)).body as SectionBody[];
      expect(second).toEqual(first);
      expect(await inClinic((tx) => tx.visitSpecialtySection.count({ where: { visitId } }))).toBe(1);
    });

    test("F5: a completed visit's section reads, and so prints, as written after the doctor's copy changes", async () => {
      const { visitId, base } = await draft();
      const [opened] = (await call("POST", `${base}/open`, doctorToken)).body as SectionBody[];
      expect((await call("PUT", `${base}/DERMATOLOGY`, doctorToken, { values: { lesion_site: "Scalp", itch: true } })).status).toBe(200);
      await inClinic((tx) => tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date() } }));
      await addToCopy(copyId, "Added after the visit");
      const copy = await inClinic((tx) => tx.doctorSectionTemplate.findUniqueOrThrow({ where: { id: copyId } }));
      const hideItch = (copy.fields as StoredField[]).map((f) => (f.source === "own" ? { key: f.key, label: f.label, type: f.type, hidden: f.hidden } : { key: f.key, hidden: f.hidden || f.key === "itch" }));
      expect((await updateOwnSectionTemplate(sectionCaller(), copyId, hideItch)).ok).toBe(true);
      const [later] = (await call("GET", base, doctorToken)).body as SectionBody[];
      expect(later?.fields).toEqual(opened?.fields);
      expect(later?.values).toEqual({ lesion_site: "Scalp", itch: true });
    });

    test("a value for a field the copy gained after the section opened is refused: the snapshot decides, not the live template", async () => {
      const { base } = await draft();
      await call("POST", `${base}/open`, doctorToken);
      const smuggled = await addToCopy(copyId, "Smuggled");
      const refused = await call("PUT", `${base}/DERMATOLOGY`, doctorToken, { values: { [smuggled]: "x" } });
      expect(refused).toMatchObject({ status: 422, body: { code: "UNKNOWN_SECTION_FIELD", params: { name: smuggled } } });
      const hidden = await call("PUT", `${base}/DERMATOLOGY`, doctorToken, { values: { photos_taken: true } });
      expect(hidden).toMatchObject({ status: 422, body: { code: "UNKNOWN_SECTION_FIELD" } });
    });
  });

  test("a value of the wrong kind is refused with its own code, and nothing is written", async () => {
    await setSpecialties(["INTERNAL_MEDICINE"]);
    const { visitId, base } = await draft();
    await call("POST", `${base}/open`, doctorToken);
    for (const values of [{ bmi: "heavy" }, { smoking: "Sometimes" }, { medications_reviewed: "yes" }]) {
      const refused = await call("PUT", `${base}/INTERNAL_MEDICINE`, doctorToken, { values });
      expect(refused).toMatchObject({ status: 422, body: { code: "SECTION_VALUE_INVALID", params: { name: Object.keys(values)[0] } } });
    }
    const row = await inClinic((tx) => tx.visitSpecialtySection.findFirstOrThrow({ where: { visitId } }));
    expect(row.fieldValues).toEqual({});
  });

  test("values are stored as typed, byte for byte, and a blank one clears its field", async () => {
    await setSpecialties(["PAEDIATRICS"]);
    const { visitId, base } = await draft();
    await call("POST", `${base}/open`, doctorToken);
    const typed = "  Speech delay — مراجعة بعد شهر  ";
    const saved = await call("PUT", `${base}/PAEDIATRICS`, doctorToken, { values: { developmental_concerns: typed, informant: "Mother", feeding: "  " } });
    expect(saved.status).toBe(200);
    const row = await inClinic((tx) => tx.visitSpecialtySection.findFirstOrThrow({ where: { visitId } }));
    expect(row.fieldValues).toEqual({ developmental_concerns: typed, informant: "Mother" });
  });

  test("the snapshot cannot be rewritten in the database either, with the service bypassed", async () => {
    await setSpecialties(["PAEDIATRICS"]);
    const { visitId, base } = await draft();
    await call("POST", `${base}/open`, doctorToken);
    await expect(inClinic((tx) => tx.$executeRaw`UPDATE visit_specialty_sections SET fields_as_used = '[]'::jsonb WHERE visit_id = ${visitId}::uuid`))
      .rejects.toThrow(/snapshot a section was opened with is fixed/);
  });

  test("reception is refused at the route, for reading and writing", async () => {
    await setSpecialties(["PAEDIATRICS"]);
    const { base } = await draft();
    await call("POST", `${base}/open`, doctorToken);
    expect((await call("GET", base, receptionToken)).status).toBe(403);
    expect((await call("POST", `${base}/open`, receptionToken)).status).toBe(403);
    expect((await call("PUT", `${base}/PAEDIATRICS`, receptionToken, { values: {} })).status).toBe(403);
  });

  test("a completed visit's section is no longer written through this route", async () => {
    await setSpecialties(["PAEDIATRICS"]);
    const { visitId, base } = await draft();
    await call("POST", `${base}/open`, doctorToken);
    await inClinic((tx) => tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date() } }));
    const refused = await call("PUT", `${base}/PAEDIATRICS`, doctorToken, { values: { informant: "Mother" } });
    expect(refused).toMatchObject({ status: 409, body: { code: "ALREADY_COMPLETED" } });
    expect(((await call("GET", base, doctorToken)).body as SectionBody[])[0]?.values).toEqual({});
  });

  test("charts D0: a v2 section stores an odontogram through the route; PAEDIATRICS v3 has no growth chart and no weight field", async () => {
    await setSpecialties(["DENTISTRY", "PAEDIATRICS"]);
    const { visitId, base } = await draft();
    const sections = (await call("POST", `${base}/open`, doctorToken)).body as SectionBody[];
    // DENTISTRY 3 since 2026-11-21: version 2's fields, with the vitals section hidden.
    expect(sections.map((s) => [s.code, s.basedOnVersion, s.fields[0]?.key])).toEqual([["DENTISTRY", 3, "dental_chart"], ["PAEDIATRICS", 3, "feeding"]]);
    const chart = { dentition: "MIXED", teeth: { "55": { tooth: ["RETAINED_ROOT"] }, "16": { surfaces: { O: ["CARIES"] } } } };
    expect((await call("PUT", `${base}/DENTISTRY`, doctorToken, { values: { dental_chart: chart } })).status).toBe(200);
    const row = await inClinic((tx) => tx.visitSpecialtySection.findFirstOrThrow({ where: { visitId, code: "DENTISTRY" } }));
    expect(row.fieldValues).toEqual({ dental_chart: chart });
    expect(await call("PUT", `${base}/PAEDIATRICS`, doctorToken, { values: { growth_chart: { weight: 10 } } }))
      .toMatchObject({ status: 422, body: { code: "UNKNOWN_SECTION_FIELD", params: { name: "growth_chart" } } });
    expect(await call("PUT", `${base}/PAEDIATRICS`, doctorToken, { values: { weight: 10 } }))
      .toMatchObject({ status: 422, body: { code: "UNKNOWN_SECTION_FIELD", params: { name: "weight" } } });
  });

  describe("ruled 2026-11-21: the vitals section is part of the template version", () => {
    const showVitals = (body: unknown) => Object.fromEntries((body as Array<SectionBody & { showVitals: boolean }>).map((s) => [s.code, s.showVitals]));
    // The application role may not delete a doctor's copy; the test clears it as the superuser.
    const clearCopies = async () => {
      const client = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
      await client.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.current_actor_id', $1, true), set_config('app.current_tenant_id', $2, true)", [clinic.userId, clinic.tenantId]);
        await client.query("DELETE FROM doctor_section_templates WHERE doctor_id = $1", [clinic.doctorId]);
        await client.query("COMMIT");
      } finally { await client.end(); }
    };

    test("a section opened on the newest default version: DENTISTRY and ENT hide vitals, the others show them", async () => {
      await clearCopies();
      await setSpecialties(["DENTISTRY", "ENT", "INTERNAL_MEDICINE"]);
      const { base } = await draft();
      expect(showVitals((await call("POST", `${base}/open`, doctorToken)).body)).toEqual({ DENTISTRY: false, ENT: false, INTERNAL_MEDICINE: true });
    });

    test("a doctor's copy on the earlier version keeps vitals until they adopt the new one", async () => {
      await clearCopies();
      await setSpecialties(["DENTISTRY"]);
      const copyId = randomUUID();
      await inClinic(async (tx) => {
        const v2 = await tx.specialtyTemplate.findUniqueOrThrow({ where: { code_version: { code: "DENTISTRY", version: 2 } } });
        const fields = (v2.fields as object[]).map((field) => ({ ...field, source: "default", hidden: false }));
        await tx.doctorSectionTemplate.create({ data: injected({ id: copyId, doctorId: clinic.doctorId, code: "DENTISTRY", basedOnVersion: 2, fields: fields as never }) });
      });
      const before = await draft();
      expect(showVitals((await call("POST", `${before.base}/open`, doctorToken)).body)).toEqual({ DENTISTRY: true });
      const adopted = await adoptLatestSectionTemplate(sectionCaller(), copyId);
      expect(adopted.ok).toBe(true);
      const after = await draft();
      expect(showVitals((await call("POST", `${after.base}/open`, doctorToken)).body)).toEqual({ DENTISTRY: false });
    });
  });
});
