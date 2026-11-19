// WhatsApp consent at the desk (ruled 2026-11-18): a booking with the box ticked makes the patient sendable, unticked leaves them refused,
// a revocation on the file (with a reason) or the patient's «إيقاف» stops the next send; each entry names its source, staff and clinic time.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { ThrottlingModule } from "../../src/common/throttling.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { AppointmentsController } from "../../src/modules/appointments/appointments.controller.ts";
import { mintSlotToken } from "../../src/modules/appointments/slot-token.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { PatientsController } from "../../src/modules/patients/patients.controller.ts";
import { WhatsAppConsentController } from "../../src/modules/patients/whatsapp-consent.controller.ts";
import { revokeByStop } from "../../src/modules/patients/whatsapp-consent.ts";
import { runOutboundPass, type OutboundDeps } from "../../src/modules/whatsapp/outbound-messages.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { generateFixturePhone } from "../fixture-phone.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  imports: [ThrottlingModule],
  controllers: [AppointmentsController, PatientsController, WhatsAppConsentController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class ConsentTestModule {}

type Consent = { state: string; source: string | null; recordedBy: string | null; clinicTime: string | null; reason: string | null };

describe("WhatsApp consent at the desk", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let desk = "";
  let slot = 0;
  const sentTo: string[] = [];
  const deps: OutboundDeps = {
    sendTemplate: async (_id, to) => { sentTo.push(to); return { externalMessageId: `wamid.${randomUUID()}` }; },
    sendText: async () => ({ externalMessageId: `wamid.${randomUUID()}` }),
  };
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${desk}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
  };
  const register = async (whatsappConsent?: boolean) => {
    const created = await call("POST", "/patients", {
      fullNameAr: "مريض الاستقبال", phoneE164: generateFixturePhone(), gender: "FEMALE", dateOfBirth: "1990-04-02", nationality: "EG", relationshipToContact: "SELF",
      ...(whatsappConsent === undefined ? {} : { whatsappConsent }),
    });
    if (created.status !== 201) throw new Error(`registration refused: ${JSON.stringify(created.body)}`);
    return (created.body as { id: string; phoneE164: string });
  };
  const book = async (patientId: string, whatsappConsent?: boolean) => {
    const start = new Date(Date.UTC(2027, 4, 3, 7, 0) + slot++ * 30 * 60_000);
    const slotToken = mintSlotToken({ tenantId: clinic.tenantId, doctorId: clinic.doctorId, serviceId: clinic.serviceId, branchId: clinic.branchId, startMs: start.getTime(), endMs: start.getTime() + 30 * 60_000 }, new Date());
    const booked = await call("POST", "/appointments", { slotToken, patientId, source: "RECEPTION", ...(whatsappConsent === undefined ? {} : { whatsappConsent }) });
    expect(booked.status).toBe(201);
    return (booked.body as { appointmentId: string }).appointmentId;
  };
  const consentOf = async (patientId: string) => (await call("GET", `/patients/${patientId}/whatsapp-consent`)).body as Consent;
  /** A message owed to the booking's patient, and whether the outbox sends it or skips it. */
  const nextSend = async (appointmentId: string) => {
    const id = randomUUID();
    await inClinic((tx) => tx.outboundMessageIntent.create({ data: injected({ id, appointmentId, kind: "REMINDER_AUTO_CANCELLED", dedupeKey: `t:${id}`, nextAttemptAt: new Date(Date.now() - 1000) }) }));
    await runOutboundPass(new Date(), deps);
    return inClinic((tx) => tx.outboundMessageIntent.findUniqueOrThrow({ where: { id }, select: { status: true, skippedReason: true } }));
  };

  beforeAll(async () => {
    process.env["WHATSAPP_ACCESS_TOKEN"] = "test-token";
    process.env["BOT_CREDENTIAL_ID"] = "test-credential";
    process.env["BOT_CREDENTIAL_SECRET"] = "test-secret";
    clinic = await seedClinic();
    await inClinic((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { whatsappPhoneNumberId: `pn-${randomUUID()}` } }));
    const botUserId = await createTestUser();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: randomUUID(), userId: botUserId, role: "AI_AGENT", status: "ACTIVE" }) }));
    desk = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(ConsentTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("a desk booking with the box ticked makes the patient sendable, recorded as DESK_VERBAL with the staff member and the clinic time", async () => {
    const patient = await register();
    expect((await consentOf(patient.id)).state).toBe("NONE");
    const appointmentId = await book(patient.id, true);
    const consent = await consentOf(patient.id);
    expect(consent).toMatchObject({ state: "GRANTED", source: "DESK_VERBAL" });
    expect(consent.recordedBy).toBeTruthy();
    expect(consent.clinicTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(await nextSend(appointmentId)).toMatchObject({ status: "SENT" });
    expect(sentTo).toContain(patient.phoneE164.replace(/\D/g, ""));
  });

  test("a desk booking left unticked leaves the patient refused", async () => {
    const patient = await register();
    const appointmentId = await book(patient.id, false);
    expect((await consentOf(patient.id)).state).toBe("NONE");
    expect(await nextSend(appointmentId)).toMatchObject({ status: "SKIPPED", skippedReason: "NO_CONSENT" });
  });

  test("the registration form's box records consent too, and a second tick writes no second entry", async () => {
    const patient = await register(true);
    expect(await consentOf(patient.id)).toMatchObject({ state: "GRANTED", source: "DESK_VERBAL" });
    await book(patient.id, true);
    expect(await inClinic((tx) => tx.consent.count({ where: { patientId: patient.id } }))).toBe(1);
  });

  test("a revocation on the file needs a reason, shows who and why, and stops the next send", async () => {
    const patient = await register(true);
    expect((await call("POST", `/patients/${patient.id}/whatsapp-consent/revoke`, {})).status).toBe(400);
    expect(await call("POST", `/patients/${patient.id}/whatsapp-consent/revoke`, { reason: "   " })).toMatchObject({ status: 422, body: { code: "REASON_REQUIRED" } });
    const revoked = await call("POST", `/patients/${patient.id}/whatsapp-consent/revoke`, { reason: "طلب المريض بالهاتف" });
    expect(revoked).toMatchObject({ status: 201, body: { state: "WITHDRAWN", source: "DESK_REVOKED", reason: "طلب المريض بالهاتف" } });
    expect(await call("POST", `/patients/${patient.id}/whatsapp-consent/revoke`, { reason: "مرة أخرى" })).toMatchObject({ status: 422, body: { code: "WHATSAPP_CONSENT_NOT_GIVEN" } });
    const appointmentId = await book(patient.id);
    expect(await nextSend(appointmentId)).toMatchObject({ status: "SKIPPED", skippedReason: "NO_CONSENT" });
  });

  test("the patient's «إيقاف» withdraws every consenting patient on the number, and the next send is skipped", async () => {
    const patient = await register(true);
    const appointmentId = await book(patient.id);
    const revoked = await revokeByStop(clinic.tenantId, actorFor(clinic.userId), patient.phoneE164, `wamid.${randomUUID()}`, new Date());
    expect(revoked).toBe(1);
    expect(await consentOf(patient.id)).toMatchObject({ state: "WITHDRAWN", source: "WHATSAPP_STOP" });
    expect(await nextSend(appointmentId)).toMatchObject({ status: "SKIPPED", skippedReason: "NO_CONSENT" });
  });

  test("the file records the same DESK_VERBAL consent for an existing patient, as reception or a doctor, and they become sendable", async () => {
    const patient = await register();
    const appointmentId = await book(patient.id);
    const recorded = await call("POST", `/patients/${patient.id}/whatsapp-consent`);
    expect(recorded).toMatchObject({ status: 201, body: { state: "GRANTED", source: "DESK_VERBAL", phoneE164: patient.phoneE164 } });
    expect(await nextSend(appointmentId)).toMatchObject({ status: "SENT" });
    const second = await register();
    const doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    const byDoctor = await fetch(`${baseUrl}/patients/${second.id}/whatsapp-consent`, { method: "POST", headers: { authorization: `Bearer ${doctor}` } });
    expect(byDoctor.status).toBe(201);
    expect((await consentOf(second.id)).state).toBe("GRANTED");
    expect((await call("POST", `/patients/${randomUUID()}/whatsapp-consent`)).status).toBe(404);
  });

  test("the database refuses a desk revocation with no reason", async () => {
    await expect(inClinic((tx) => tx.consent.create({ data: injected({
      id: randomUUID(), patientId: clinic.patientId, purpose: "WHATSAPP_COMMS", granted: false, grantedAt: new Date(), withdrawnAt: new Date(),
      capturedByUserId: clinic.userId, source: "DESK_REVOKED", evidence: {},
    }) }))).rejects.toThrow(/consents_desk_revocation_has_reason/);
  });
});
