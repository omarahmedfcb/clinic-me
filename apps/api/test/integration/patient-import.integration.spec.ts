// PATIENT-IMPORT-DESIGN through HTTP: a preview writes nothing; the import writes one audited batch with its id, keeps an old
// file number that fits, skips an existing phone, refuses 5,001 rows whole, and the same file sent again creates nothing more.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { readSheet as readXlsx } from "read-excel-file/node";
import writeExcelFile from "write-excel-file/node";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { ThrottlingModule } from "../../src/common/throttling.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { PatientImportController } from "../../src/modules/patients/import/patient-import.controller.ts";
import { HEADERS } from "../../src/modules/patients/import/import-rows.ts";
import { createPatient, getPatient, updatePatient } from "../../src/modules/patients/patients.service.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { generateFixturePhone } from "../fixture-phone.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ imports: [ThrottlingModule], controllers: [PatientImportController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class ImportTestModule {}

type Cell = string | number;
const local = (e164: string) => `0${e164.slice(3)}`;
const xlsx = async (rows: Cell[][]) => (await writeExcelFile([Object.values(HEADERS), ...rows].map((r) => r.map((value) => ({ value })))).toBuffer()) as Buffer;

describe("importing a clinic's patient file", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  const tokens = { reception: "", owner: "" };
  const users: string[] = [];

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const send = async (path: string, bytes: Buffer, who: keyof typeof tokens = "reception") => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), "مرضى العيادة.xlsx");
    const response = await fetch(`${baseUrl}/patients/import${path}`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}` }, body: form });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  const patientsWithPhones = (phones: string[]) => inClinic((tx) => tx.patient.findMany({ where: { phoneE164: { in: phones } }, orderBy: { fullNameAr: "asc" } }));

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
    for (const role of ["RECEPTIONIST", "OWNER"] as const) {
      const userId = await createTestUser();
      users.push(userId);
      const membershipId = randomUUID();
      await inClinic((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
      tokens[role === "OWNER" ? "owner" : "reception"] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
    }
    app = await NestFactory.create<NestExpressApplication>(ImportTestModule, { logger: false });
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

  test("the template carries the Arabic headers, an example row and an instructions sheet", async () => {
    const response = await fetch(`${baseUrl}/patients/import/template`, { headers: { authorization: `Bearer ${tokens.reception}` } });
    expect(response.status).toBe(200);
    const bytes = Buffer.from(await response.arrayBuffer());
    const rows = await readXlsx(bytes);
    expect(rows[0]).toEqual(Object.values(HEADERS));
    expect(rows).toHaveLength(2);
    expect((await readXlsx(bytes, "التعليمات")).length).toBeGreaterThan(6);
  });

  test("a preview counts what would be created, skipped and refused, and writes nothing", async () => {
    const [a, b] = [generateFixturePhone(), generateFixturePhone()];
    const existing = await inClinic((tx) => tx.patient.findUniqueOrThrow({ where: { id: clinic.patientId }, select: { phoneE164: true, fullNameAr: true } }));
    const file = await xlsx([["سارة محمود", local(a), "أنثى", "15/03/1985"], [existing.fullNameAr, local(existing.phoneE164)], ["منى سعيد", "12345"], ["كريم عادل", local(b)],
      ["ابن المريض المسجَّل", local(existing.phoneE164)]]);
    const before = await inClinic((tx) => tx.patient.count());
    const { status, body } = await send("/preview", file);
    expect(status).toBe(200);
    expect(body.preview.counts).toEqual({ create: 3, skipped: 1, errors: 1 });
    expect(body.preview.skipped).toEqual([{ row: 3, fullName: existing.fullNameAr, reason: "EXISTING_PATIENT" }]);
    expect(body.preview.errors).toEqual([{ row: 4, fullName: "منى سعيد", reason: "INVALID_PHONE" }]);
    expect(await inClinic((tx) => tx.patient.count())).toBe(before);
    expect(await inClinic((tx) => tx.patientImport.count())).toBe(0);
  });

  test("the import writes one batch with its id and search keys, no consent, the old number kept and the counter past it", async () => {
    const [a, b, c] = [generateFixturePhone(), generateFixturePhone(), generateFixturePhone()];
    const counter = (await prisma.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { nextPatientFileNumber: true } })).nextPatientFileNumber;
    const kept = counter + 500;
    const { status, body } = await send("", await xlsx([["هالة يوسف", local(a), "أنثى", "40", String(kept)], ["يوسف عمر", local(b), "ذكر"], ["عمر يوسف", local(c).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]!)]]));
    expect(status).toBe(200);
    expect(body.imported.counts).toEqual({ create: 3, skipped: 0, errors: 0 });
    const created = await patientsWithPhones([a, b, c]);
    expect(created).toHaveLength(3);
    expect(new Set(created.map((p) => p.importId))).toEqual(new Set([body.imported.importId]));
    expect(created.every((p) => p.nameSearchLatin !== null && p.status === "ACTIVE")).toBe(true);
    expect(created.find((p) => p.phoneE164 === a)).toMatchObject({ fileNumber: kept, gender: "FEMALE", dateOfBirth: new Date(`${new Date().getUTCFullYear() - 40}-01-01T00:00:00.000Z`), dateOfBirthEstimated: true });
    expect(created.filter((p) => p.phoneE164 !== a).every((p) => !p.dateOfBirthEstimated)).toBe(true);
    expect(created.filter((p) => p.phoneE164 !== a).every((p) => p.fileNumber > kept)).toBe(true);
    expect(await inClinic((tx) => tx.consent.count({ where: { patientId: { in: created.map((p) => p.id) } } }))).toBe(0);
    const audited = await inClinic((tx) => tx.auditLog.count({ where: { entityType: "patients", action: "CREATE", entityId: { in: created.map((p) => p.id) } } }));
    expect(audited).toBe(3);
    const row = await inClinic((tx) => tx.patientImport.findUniqueOrThrow({ where: { id: body.imported.importId } }));
    expect(row).toMatchObject({ createdCount: 3, skippedCount: 0, errorCount: 0, fileName: "مرضى العيادة.xlsx" });
  });

  test("an estimated birth date stays marked until a date is entered; then the mark is cleared (ruled 2026-11-28)", async () => {
    const phone = generateFixturePhone();
    expect((await send("", await xlsx([["تقدير العمر", local(phone), "", "30"]]))).body.imported.counts.create).toBe(1);
    const [patient] = await patientsWithPhones([phone]);
    expect((await getPatient({ tenantId: clinic.tenantId, actor: actorFor(clinic.userId) }, patient!.id))?.dateOfBirthEstimated).toBe(true);
    await updatePatient({ tenantId: clinic.tenantId, actor: actorFor(clinic.userId) }, patient!.id, { notes: "بلا تاريخ" });
    expect((await patientsWithPhones([phone]))[0]?.dateOfBirthEstimated).toBe(true);
    await updatePatient({ tenantId: clinic.tenantId, actor: actorFor(clinic.userId) }, patient!.id, { dateOfBirth: new Date("1996-04-09T00:00:00.000Z") });
    expect((await patientsWithPhones([phone]))[0]).toMatchObject({ dateOfBirthEstimated: false, dateOfBirth: new Date("1996-04-09T00:00:00.000Z") });
  });

  test("a different name on a known phone joins that household's contact as OTHER; the same name is skipped (ruled 2026-11-28)", async () => {
    const desk = await createPatient({ tenantId: clinic.tenantId, actor: actorFor(clinic.userId) }, {
      fullNameAr: "منى المسجَّلة", phoneE164: generateFixturePhone(), gender: "FEMALE", dateOfBirth: new Date("1980-01-02T00:00:00.000Z"), nationality: "EG", relationshipToContact: "SELF" });
    const existing = await inClinic((tx) => tx.patient.findUniqueOrThrow({ where: { id: desk.id }, select: { phoneE164: true, fullNameAr: true, contactId: true } }));
    expect(existing.contactId).not.toBeNull();
    const { body } = await send("", await xlsx([[existing.fullNameAr, local(existing.phoneE164)], ["ابنة المريض المسجَّل", local(existing.phoneE164)]]));
    expect(body.imported.counts).toEqual({ create: 1, skipped: 1, errors: 0 });
    const joined = await inClinic((tx) => tx.patient.findFirstOrThrow({ where: { importId: body.imported.importId } }));
    expect(joined).toMatchObject({ fullNameAr: "ابنة المريض المسجَّل", contactId: existing.contactId, relationshipToContact: "OTHER" });
  });

  test("the same file sent again creates nothing and answers with the first summary; an edited copy skips every row", async () => {
    const [a, b] = [generateFixturePhone(), generateFixturePhone()];
    const rows: Cell[][] = [["رنا فؤاد", local(a)], ["فؤاد رنا", local(b)]];
    const file = await xlsx(rows);
    const first = await send("", file);
    expect(first.body.imported.counts.create).toBe(2);
    const again = await send("", file);
    expect(again.body.alreadyImported).toMatchObject({ importId: first.body.imported.importId, created: 2 });
    const edited = await send("", await xlsx(rows.map((r) => [...r, "", "", "", "نسخة"])));
    expect(edited.body.imported.counts).toEqual({ create: 0, skipped: 2, errors: 0 });
    expect(await patientsWithPhones([a, b])).toHaveLength(2);
  });

  test("two sendings of one file at once create it once", async () => {
    const phones = Array.from({ length: 20 }, () => generateFixturePhone());
    const file = await xlsx(phones.map((p, i) => [`مريض متزامن ${i}`, local(p)]));
    const results = await Promise.all([send("", file), send("", file)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(results.map((r) => Object.keys(r.body).join()).sort()).toEqual(["alreadyImported", "imported"]);
    expect(await patientsWithPhones(phones)).toHaveLength(20);
  });

  test("5,001 rows are refused whole, and nothing is written", async () => {
    const before = await inClinic((tx) => tx.patient.count());
    const rows = Array.from({ length: 5001 }, (_, i) => [`مريض ${i}`, `010${String(i).padStart(8, "0")}`]);
    const { status, body } = await send("", await xlsx(rows));
    expect(status).toBe(200);
    expect(body).toEqual({ refused: "TOO_MANY_ROWS", rows: 5001 });
    expect(await inClinic((tx) => tx.patient.count())).toBe(before);
  }, 60_000);

  test("another clinic's patient with the phone does not skip the row; a role without patients.write is refused", async () => {
    const phone = generateFixturePhone();
    await withTenant(other.tenantId, actorFor(other.userId), (tx) => tx.patient.create({ data: injected({
      id: randomUUID(), fullNameAr: "مريض عيادة أخرى", phoneE164: phone, relationshipToContact: "SELF", status: "ACTIVE" }) }));
    const file = await xlsx([["مريض هنا", local(phone)]]);
    expect((await send("/preview", file)).body.preview.counts).toEqual({ create: 1, skipped: 0, errors: 0 });
    expect((await send("/preview", file, "owner")).status).toBe(403);
  });
});
