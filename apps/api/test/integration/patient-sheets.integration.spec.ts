// CHARTS-DESIGN §17: a sheet sent without consent is refused and writes nothing; a send with no approved template or no connection is held,
// never skipped, and says so; the link opens the sheet exactly as sent, and each link type is refused on the other's route.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { ThrottlingModule } from "../../src/common/throttling.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../../src/modules/attachments/storage/storage-provider.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ensureWhatsAppConsent } from "../../src/modules/bot/bot.service.ts";
import { EyeController } from "../../src/modules/ophthalmology/eye.controller.ts";
import { PatientSheetsController } from "../../src/modules/patient-sheets/patient-sheets.controller.ts";
import { PublicSheetsController } from "../../src/modules/patient-sheets/public-sheets.controller.ts";
import { issueVisitDocumentLink } from "../../src/modules/visit-documents/visit-document-links.ts";
import { VisitDocumentsController } from "../../src/modules/visit-documents/visit-documents.controller.ts";
import { runOutboundPass, WAITING_FOR_CONNECTION, type OutboundDeps } from "../../src/modules/whatsapp/outbound-messages.ts";
import type { WhatsAppTemplateSend } from "../../src/modules/whatsapp/whatsapp-graph-client.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  imports: [ThrottlingModule],
  controllers: [PatientSheetsController, PublicSheetsController, VisitDocumentsController, EyeController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }, { provide: STORAGE_PROVIDER, useValue: {} as StorageProvider }],
})
class SheetTestModule {}

type Sheet = { kind: string; content: { record: { rows: Array<{ current: { od: { sphere: number | null } } }> }; patient: { fullNameAr: string } } };

describe("charts §17: sending a patient sheet on WhatsApp", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctorToken = "";
  let receptionToken = "";
  let appointmentId = "";
  let visitId = "";
  const sent: WhatsAppTemplateSend[] = [];
  const deps: OutboundDeps = {
    sendTemplate: async (_id, _to, template) => { sent.push(template); return { externalMessageId: `wamid.${randomUUID()}` }; },
    sendText: async () => ({ externalMessageId: `wamid.${randomUUID()}` }),
  };
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown, token = doctorToken) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
  };
  const send = (kind = "SPECTACLES", token = doctorToken) => call("POST", "/patient-sheets/send", { appointmentId, kind }, token);
  const eye = (sphere: number) => ({ vaUnaided: "6/12", vaCorrected: "6/6", vaPinhole: null, iop: 15, sphere, cylinder: null, axis: null, add: null });
  const intentOf = async (sendId: string) => inClinic(async (tx) => {
    const row = await tx.patientSheetSend.findUniqueOrThrow({ where: { id: sendId }, select: { intentId: true } });
    return tx.outboundMessageIntent.findUniqueOrThrow({ where: { id: row.intentId } });
  });
  const connect = (phoneNumberId: string | null) => inClinic((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { whatsappPhoneNumberId: phoneNumberId } }));

  beforeAll(async () => {
    process.env["WHATSAPP_ACCESS_TOKEN"] = "test-token";
    process.env["BOT_CREDENTIAL_ID"] = "test-credential";
    process.env["BOT_CREDENTIAL_SECRET"] = "test-secret";
    delete process.env["WHATSAPP_PATIENT_SHEET_TEMPLATE"];
    clinic = await seedClinic();
    appointmentId = randomUUID();
    visitId = randomUUID();
    const start = new Date("2026-06-07T08:00:00Z");
    await inClinic(async (tx) => {
      await tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
          scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
          arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
        }),
      });
      await tx.visit.create({ data: injected({ id: visitId, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status: "DRAFT", createdBy: clinic.userId }) });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "OPHTHALMOLOGY", position: 1 }) });
    });
    await connect(null);
    const botUserId = await createTestUser();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: randomUUID(), userId: botUserId, role: "AI_AGENT", status: "ACTIVE" }) }));
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    receptionToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(SheetTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    delete process.env["WHATSAPP_PATIENT_SHEET_TEMPLATE"];
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("a send without WhatsApp consent is refused, and nothing is written", async () => {
    expect(await send()).toMatchObject({ status: 422, body: { code: "SHEET_SEND_NO_CONSENT" } });
    expect(await inClinic((tx) => tx.patientSheetSend.count({ where: { visitId } }))).toBe(0);
    expect(await inClinic((tx) => tx.outboundMessageIntent.count({ where: { appointmentId, kind: "PATIENT_SHEET" } }))).toBe(0);
  });

  test("reception is refused at the route; a record outside the doctor's specialties is refused; an empty sheet sends nothing", async () => {
    await ensureWhatsAppConsent({ tenantId: clinic.tenantId, actor: actorFor(clinic.userId) }, clinic.patientId, `wamid.${randomUUID()}`, new Date());
    expect((await send("SPECTACLES", receptionToken)).status).toBe(403);
    expect(await send("ANTENATAL")).toMatchObject({ status: 403, body: { code: "RECORD_NOT_YOUR_SPECIALTY" } });
    expect(await send("SPECTACLES")).toMatchObject({ status: 422, body: { code: "SHEET_EMPTY" } });
    expect((await call("POST", "/patient-sheets/send", { appointmentId, kind: "INVOICE" })).status).toBe(400);
  });

  test("with no approved template the send is held and says so; the outbox leaves it pending, sending nothing", async () => {
    expect((await call("POST", `/patients/${clinic.patientId}/eyes`, { appointmentId, od: eye(-2.5), os: eye(-2) })).status).toBe(201);
    const held = await send();
    expect(held).toMatchObject({ status: 201, body: { state: "HELD_TEMPLATE" } });
    await runOutboundPass(new Date(), deps);
    expect(await intentOf((held.body as { id: string }).id)).toMatchObject({ status: "PENDING" });
    expect(sent).toHaveLength(0);
  });

  test("with no WhatsApp connection the send is held and says so, then goes once the clinic connects, opening the sheet as sent", async () => {
    process.env["WHATSAPP_PATIENT_SHEET_TEMPLATE"] = "patient_sheet_v1";
    const held = await send();
    expect(held).toMatchObject({ status: 201, body: { state: "HELD_NO_CONNECTION" } });
    const id = (held.body as { id: string }).id;
    await runOutboundPass(new Date(), deps);
    expect(await intentOf(id)).toMatchObject({ status: "PENDING", lastError: WAITING_FOR_CONNECTION });
    expect(sent).toHaveLength(0);
    const listed = await call("GET", `/patient-sheets?appointmentId=${appointmentId}`);
    expect(listed.body).toEqual(expect.arrayContaining([expect.objectContaining({ id, kind: "SPECTACLES", state: "HELD_NO_CONNECTION" })]));

    await connect(`pn-${randomUUID()}`);
    await inClinic((tx) => tx.outboundMessageIntent.updateMany({ where: { kind: "PATIENT_SHEET", appointmentId }, data: { nextAttemptAt: new Date() } }));
    await runOutboundPass(new Date(Date.now() + 1000), deps);
    expect(await intentOf(id)).toMatchObject({ status: "SENT" });
    const message = sent.find((template) => template.name === "patient_sheet_v1");
    expect(message?.urlButtonSuffix).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(message)).toContain("وصفة النظارة");

    expect((await call("POST", `/patients/${clinic.patientId}/eyes`, { appointmentId, od: eye(-4), os: eye(-2), reason: "إعادة القياس" })).status).toBe(201);
    const opened = await call("GET", `/public/patient-sheets/${message!.urlButtonSuffix}`, undefined, "");
    expect(opened.status).toBe(200);
    const sheet = opened.body as Sheet;
    expect(sheet.kind).toBe("SPECTACLES");
    expect(sheet.content.record.rows[0]?.current.od.sphere).toBe(-2.5);
    expect(JSON.stringify(sheet)).not.toMatch(/diagnosis|complaint|prescription/);
  });

  test("a sheet token never opens the visit's papers, and a visit-papers token never opens a sheet", async () => {
    const sheetToken = sent.find((template) => template.name === "patient_sheet_v1")!.urlButtonSuffix!;
    await inClinic((tx) => tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date() } }));
    const { token: papersToken } = await inClinic((tx) => issueVisitDocumentLink(tx, { visitId, intentId: null, now: new Date() }));
    expect((await call("GET", `/public/visit-documents/${papersToken}`, undefined, "")).status).toBe(200);
    expect((await call("GET", `/public/visit-documents/${sheetToken}`, undefined, "")).status).toBe(404);
    expect((await call("GET", `/public/patient-sheets/${papersToken}`, undefined, "")).status).toBe(404);
  });

  test("each send is audited as its own row", async () => {
    const rows = await inClinic((tx) => tx.$queryRaw<Array<{ kind: string; sentBy: string }>>`
      SELECT new_state->>'kind' AS kind, new_state->>'sent_by_user_id' AS "sentBy" FROM audit_logs
      WHERE entity_type = 'patient_sheet_sends' AND action = 'CREATE' ORDER BY created_at, id`);
    expect(rows).toEqual([{ kind: "SPECTACLES", sentBy: clinic.userId }, { kind: "SPECTACLES", sentBy: clinic.userId }]);
  });
});
