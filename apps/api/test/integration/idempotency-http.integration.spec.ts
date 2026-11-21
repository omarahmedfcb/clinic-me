// OFFLINE-ASSESSMENT §6 (ruled 2026-11-21): the connection drops mid-save, after the request reached the server, and the client resends
// with the same Idempotency-Key: the write happens once and the resend gets the first answer. Without a key the same resend duplicates.
import { randomUUID } from "node:crypto";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { IdempotencyInterceptor, requestHash } from "../../src/common/idempotency.interceptor.ts";
import { ThrottlingModule } from "../../src/common/throttling.module.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { PatientsController } from "../../src/modules/patients/patients.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, type ClinicFixture, seedClinic, teardownClinic } from "./fixtures.ts";

@Module({
  imports: [ThrottlingModule],
  controllers: [PatientsController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
class IdempotencyTestModule {}

describe("a write resent after a dropped connection", () => {
  let app: NestExpressApplication;
  let port = 0;
  let clinic: ClinicFixture;
  let token = "";

  const body = (name: string) => JSON.stringify({
    fullNameAr: name, phoneE164: "+201090000777", gender: "FEMALE", dateOfBirth: "1990-01-01", nationality: "EG", relationshipToContact: "SELF",
  });
  const post = (payload: string, key: string | null) =>
    fetch(`http://127.0.0.1:${port}/patients`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(key === null ? {} : { "idempotency-key": key }) },
      body: payload,
    });
  /** Sends the whole request, then destroys the socket before any response: the save runs on the server, the client never hears. */
  const dropMidSave = (payload: string, key: string) =>
    new Promise<void>((resolve) => {
      const outgoing = httpRequest({ host: "127.0.0.1", port, path: "/patients", method: "POST", headers: {
        authorization: `Bearer ${token}`, "content-type": "application/json", "content-length": Buffer.byteLength(payload), "idempotency-key": key,
      } });
      outgoing.on("error", () => resolve());
      outgoing.end(payload, () => setTimeout(() => { outgoing.destroy(); resolve(); }, 5));
    });
  const named = (name: string) => withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.patient.count({ where: { fullNameAr: name } }));
  const settled = async (name: string, expected: number) => {
    for (let attempt = 0; attempt < 100 && (await named(name)) < expected; attempt += 1) await new Promise((r) => setTimeout(r, 50));
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    app = await NestFactory.create<NestExpressApplication>(IdempotencyTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    port = ((app.getHttpServer() as Server).address() as AddressInfo).port;
    token = await issueAccessToken({ sub: clinic.userId, membershipId: randomUUID(), tenantId: clinic.tenantId, role: "RECEPTIONIST" });
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("dropped mid-save and resent with its key: one patient, and the resend answers with that patient", async () => {
    const name = `مريض الانقطاع ${randomUUID().slice(0, 8)}`;
    const key = randomUUID();
    await dropMidSave(body(name), key);
    await settled(name, 1);
    let resent = await post(body(name), key);
    for (let attempt = 0; resent.status === 409 && attempt < 40; attempt += 1) {
      await new Promise((r) => setTimeout(r, 50));
      resent = await post(body(name), key);
    }
    expect(resent.status).toBe(201);
    const answered = (await resent.json()) as { id: string };
    expect(await named(name)).toBe(1);
    const stored = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.patient.findFirstOrThrow({ where: { fullNameAr: name }, select: { id: true } }));
    expect(answered.id).toBe(stored.id);
  });

  test("the control arm: the same drop and resend without a key writes the patient twice", async () => {
    const name = `مريض بلا مفتاح ${randomUUID().slice(0, 8)}`;
    await post(body(name), null);
    await post(body(name), null);
    expect(await named(name)).toBe(2);
  });

  test("a refusal is replayed as a refusal, and runs once", async () => {
    const key = randomUUID();
    const invalid = JSON.stringify({ fullNameAr: "", phoneE164: "not a phone", relationshipToContact: "SELF" });
    const first = await post(invalid, key);
    const again = await post(invalid, key);
    expect(first.status).toBeGreaterThanOrEqual(400);
    expect(again.status).toBe(first.status);
    expect(await again.json()).toEqual(await first.json());
  });

  test("the same key on a different request is refused, and nothing is written for it", async () => {
    const key = randomUUID();
    const name = `مريض المفتاح ${randomUUID().slice(0, 8)}`;
    expect((await post(body(name), key)).status).toBe(201);
    const other = await post(body(`${name} آخر`), key);
    expect(other.status).toBe(422);
    expect(((await other.json()) as { code: string }).code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(await named(`${name} آخر`)).toBe(0);
  });

  test("an attempt still running makes the resend wait: 409, and nothing written", async () => {
    const key = randomUUID();
    const name = `مريض قيد الحفظ ${randomUUID().slice(0, 8)}`;
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.$executeRaw`
      INSERT INTO idempotent_requests (tenant_id, user_id, key, request_hash)
      VALUES (${clinic.tenantId}::uuid, ${clinic.userId}::uuid, ${key}::uuid, ${requestHash("POST", "/patients", JSON.parse(body(name)))})`);
    const resent = await post(body(name), key);
    expect(resent.status).toBe(409);
    expect(((await resent.json()) as { code: string }).code).toBe("IDEMPOTENT_IN_PROGRESS");
    expect(await named(name)).toBe(0);
  });

  test("a key that is not a UUID is refused before anything runs", async () => {
    const name = `مريض مفتاح خاطئ ${randomUUID().slice(0, 8)}`;
    const refused = await post(body(name), "not-a-key");
    expect(refused.status).toBe(400);
    expect(await named(name)).toBe(0);
  });
});
