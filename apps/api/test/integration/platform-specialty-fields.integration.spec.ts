// Release F6 (TEMPLATES-DESIGN §8): the operator's read of the fields doctors added, per specialty. A label shows once two
// doctors added it (case and spaces aside); labels and counts only; the vendor's trail records the read, no clinic's does.
import { randomInt, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { createOwnSectionTemplate, updateOwnSectionTemplate } from "../../src/modules/section-templates/section-templates.service.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, readPlatformAuditRows, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const word = () => Array.from({ length: 8 }, () => String.fromCharCode(97 + randomInt(26))).join("");

describe("release F6: the fields doctors added, as the operator reads them", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let first: ClinicFixture;
  let second: ClinicFixture;
  let operatorId = "";
  let operatorToken = "";
  let doctorToken = "";
  const users: string[] = [];
  const shared = `Shared ${word()}`;
  const alone = `Alone ${word()}`;
  const sameClinic = `Folded ${word()}`;

  /** Gives the doctor behind `membershipId` a dermatology copy carrying `labels` as own fields. */
  const addOwn = async (tenantId: string, membershipId: string, actorUserId: string, labels: string[]) => {
    const caller = { tenantId, membershipId, actor: actorFor(actorUserId) };
    const created = await createOwnSectionTemplate(caller, "DERMATOLOGY");
    if (!created.ok) throw new Error(`no copy: ${created.code}`);
    const kept = created.copy.fields.map((field) => (field.source === "own" ? { key: field.key, label: field.label, type: field.type } : { key: field.key }));
    const edited = await updateOwnSectionTemplate(caller, created.copy.id, [...kept, ...labels.map((label) => ({ label, type: "text" as const }))]);
    if (!edited.ok) throw new Error(`not edited: ${edited.code}`);
  };
  const dermatology = (fixture: ClinicFixture, doctorId: string) =>
    withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) => tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId, code: "DERMATOLOGY", position: 1 }) }));

  const read = async (token: string) => {
    const response = await fetch(`${baseUrl}/platform/specialty-fields`, { headers: { authorization: `Bearer ${token}` } });
    return { status: response.status, text: await response.text() };
  };

  beforeAll(async () => {
    first = await seedClinic();
    second = await seedClinic();
    await dermatology(first, first.doctorId);
    await dermatology(second, second.doctorId);
    const colleagueUser = await createTestUser();
    users.push(colleagueUser);
    const colleagueMembership = randomUUID();
    const colleagueDoctor = randomUUID();
    await withTenant(first.tenantId, actorFor(first.userId), async (tx) => {
      await tx.membership.create({ data: injected({ id: colleagueMembership, userId: colleagueUser, role: "DOCTOR", status: "ACTIVE" }) });
      await tx.doctor.create({ data: injected({ id: colleagueDoctor, membershipId: colleagueMembership, title: "Dr.", specialty: "Dermatology", licenseNumber: `L-${word()}` }) });
    });
    await dermatology(first, colleagueDoctor);

    await addOwn(first.tenantId, first.membershipId, first.userId, [shared, alone, sameClinic]);
    await addOwn(second.tenantId, second.membershipId, second.userId, [shared]);
    await addOwn(first.tenantId, colleagueMembership, colleagueUser, [`  ${sameClinic.toUpperCase()} `]);

    operatorId = await createTestUser();
    await makeOperator(operatorId);
    operatorToken = await issuePlatformToken(operatorId, "full");
    doctorToken = await issueAccessToken({ sub: first.userId, membershipId: first.membershipId, tenantId: first.tenantId, role: "DOCTOR" });
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(first);
    await teardownClinic(second);
    for (const id of [...users, operatorId]) await deleteTestUser(id);
  });

  test("a label two doctors added is listed with how many doctors and clinics; a label one doctor added is not", async () => {
    const { status, text } = await read(operatorToken);
    expect(status).toBe(200);
    const fields = (JSON.parse(text) as { fields: Record<string, unknown>[] }).fields;
    expect(fields.find((f) => f["label"] === shared)).toEqual({ code: "DERMATOLOGY", label: shared, fieldType: "text", doctors: 2, clinics: 2 });
    expect(fields.some((f) => String(f["label"]).toLowerCase() === alone.toLowerCase())).toBe(false);
  });

  test("the same label typed with other case or spaces counts as one label", async () => {
    const fields = (JSON.parse((await read(operatorToken)).text) as { fields: Record<string, unknown>[] }).fields;
    const folded = fields.filter((f) => String(f["label"]).toLowerCase() === sameClinic.toLowerCase());
    expect(folded.map((f) => ({ doctors: f["doctors"], clinics: f["clinics"] }))).toEqual([{ doctors: 2, clinics: 1 }]);
  });

  test("nothing leaves but labels and counts: no doctor, clinic, visit or patient, by id or by name", async () => {
    const { text } = await read(operatorToken);
    for (const fields of (JSON.parse(text) as { fields: Record<string, unknown>[] }).fields) {
      expect(Object.keys(fields).sort()).toEqual(["clinics", "code", "doctors", "fieldType", "label"]);
    }
    for (const leaked of [first.doctorId, second.doctorId, first.tenantId, second.tenantId, first.patientId, "Test Tenant"]) expect(text).not.toContain(leaked);
  });

  test("the read is in the vendor's trail, and in no clinic's", async () => {
    await read(operatorToken);
    const rows = await readPlatformAuditRows("actor_user_id = $1 AND entity_type = 'doctor_section_templates' AND action = 'READ_SENSITIVE'", [operatorId]);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row["tenant_id"] === null)).toBe(true);
  });

  test("a clinic's doctor is refused the route, and the function refuses anyone who is not an operator", async () => {
    expect((await read(doctorToken)).status).toBe(401);
    await expect(withTenant(first.tenantId, actorFor(first.userId), (tx) => tx.$queryRaw`SELECT * FROM platform_specialty_added_fields()`))
      .rejects.toThrow(/not an active platform admin/);
  });
});
