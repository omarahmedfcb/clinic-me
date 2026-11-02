// Step 8 B (BRANCHES-DESIGN §9 B): the operator enables WhatsApp, clinic settings is the one writer of the connection, no read returns
// a secret, reissue re-keys the connection atomically, and disconnecting (clinic or operator) leaves no connection. Meta is stubbed.
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { uuidv7 } from "uuidv7";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { authenticateBotCredential } from "../../src/modules/bot/bot-credential.service.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { decryptSecret, loadEncryptionKey } from "../../src/modules/whatsapp/connection-crypto.ts";
import { accessTokenAad, botSecretAad } from "../../src/modules/whatsapp/whatsapp-connections.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const META_TOKEN = `EAAG-test-${randomBytes(12).toString("hex")}`;
const PHONE_NUMBER_ID = `${Date.now()}`.slice(-12);
const SIGNUP = { code: "code-from-fb-login-0123", wabaId: "1234567890", phoneNumberId: PHONE_NUMBER_ID, businessId: "99887766", skipRegistration: false };

describe("clinic settings owns the clinic's external accounts (step 8 B)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let admin = "";
  let operator = "";
  let operatorId = "";
  const users: string[] = [];
  const graphCalls: string[] = [];
  const realFetch = globalThis.fetch;

  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = async (method: string, path: string, body?: unknown, token = admin) => {
    const response = await realFetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) as Record<string, unknown> };
  };
  const setEnabled = (enabled: boolean, reason = "contract signed") => call("POST", `/platform/clinics/${clinic.tenantId}/whatsapp-enabled`, { enabled, reason }, operator);
  const liveCredentials = () => as((tx) => tx.botCredential.count({ where: { revokedAt: null } }));
  const numberClaim = () => as((tx) => tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { whatsappPhoneNumberId: true, whatsappEnabled: true } }));
  const connection = () => as((tx) => tx.whatsAppConnection.findFirstOrThrow());

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    process.env["WHATSAPP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
    process.env["WHATSAPP_APP_ID"] ??= "test-app";
    process.env["WHATSAPP_APP_SECRET"] ??= "test-app-secret";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://graph.facebook.com/")) return realFetch(input, init);
      graphCalls.push(url);
      const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/oauth/access_token")) return json({ access_token: META_TOKEN });
      if (url.includes("/phone_numbers")) return json({ data: [{ id: PHONE_NUMBER_ID, display_phone_number: "+20 100 000 0001", verified_name: "Test Clinic" }] });
      return json({ success: true });
    }) as typeof fetch;

    clinic = await seedClinic();
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "ADMIN", status: "ACTIVE" }) }));
    admin = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    operatorId = await createTestUser();
    users.push(operatorId);
    await makeOperator(operatorId);
    operator = await issuePlatformToken(operatorId, "full");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await app?.close();
    await as(async (tx) => {
      await tx.whatsAppConnection.deleteMany();
      await tx.tenant.update({ where: { id: clinic.tenantId }, data: { whatsappPhoneNumberId: null } });
    }).catch(() => undefined);
    await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id);
  });

  test("until the operator enables WhatsApp, connecting is refused before Meta is called, and the database refuses both shortcuts", async () => {
    expect((await call("GET", "/whatsapp/connection")).body).toEqual({ enabled: false, connection: null });
    expect(await call("POST", "/whatsapp/connection", SIGNUP)).toMatchObject({ status: 400, body: { reason: "WHATSAPP_NOT_ENABLED" } });
    expect(graphCalls).toEqual([]);

    await expect(as((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { whatsappEnabled: true } }))).rejects.toThrow(/only the platform operator enables WhatsApp/);
    await expect(
      as((tx) => tx.whatsAppConnection.create({ data: injected({ id: uuidv7(), wabaId: "1", phoneNumberId: "1", accessTokenEnc: "x", botCredentialId: randomUUID(), botSecretEnc: "x" }) })),
    ).rejects.toThrow(/WhatsApp is not enabled/);

    expect(await setEnabled(true)).toMatchObject({ status: 200, body: { enabled: true } });
    expect(await setEnabled(true)).toMatchObject({ status: 422, body: { code: "ALREADY_IN_THAT_STATE" } });
  });

  test("connecting stores Meta's token encrypted, and neither settings read ever returns a secret", async () => {
    const connected = await call("POST", "/whatsapp/connection", SIGNUP);
    expect(connected).toMatchObject({ status: 201, body: { connected: true, webhookSecret: expect.any(String) } });
    const signingSecret = connected.body["webhookSecret"] as string;
    expect(connected.text).not.toContain(META_TOKEN);
    const row = await connection();
    const key = loadEncryptionKey();
    const botSecret = decryptSecret(row.botSecretEnc, key, botSecretAad(clinic.tenantId));
    expect(decryptSecret(row.accessTokenEnc, key, accessTokenAad(clinic.tenantId))).toBe(META_TOKEN);
    expect(row).toMatchObject({ wabaId: SIGNUP.wabaId, phoneNumberId: PHONE_NUMBER_ID, businessId: SIGNUP.businessId, numberMode: "NEW_NUMBER" });
    expect(await authenticateBotCredential(row.botCredentialId, botSecret, new Date())).not.toBeNull();

    const reads = [await call("GET", "/whatsapp/connection"), await call("GET", "/clinic/bot-credential")];
    expect(reads[0]?.body).toMatchObject({ enabled: true, connection: { status: "ACTIVE", displayPhoneNumber: "+20 100 000 0001" } });
    for (const read of reads) {
      for (const secret of [META_TOKEN, botSecret, signingSecret, row.accessTokenEnc, row.botSecretEnc]) expect(read.text).not.toContain(secret);
    }
    expect(await call("POST", "/whatsapp/connection", SIGNUP)).toMatchObject({ status: 409, body: { reason: "ALREADY_CONNECTED" } });
  });

  test("reissue re-keys the credential and the connection together; revoking alone is refused while connected", async () => {
    expect(await call("POST", "/clinic/bot-credential/revoke")).toMatchObject({ status: 409, body: { code: "CREDENTIAL_IN_USE" } });
    const before = await connection();
    const key = loadEncryptionKey();
    const oldSecret = decryptSecret(before.botSecretEnc, key, botSecretAad(clinic.tenantId));

    const reissued = await call("POST", "/clinic/bot-credential/reissue");
    expect(reissued).toMatchObject({ status: 200, body: { reissued: true, webhookSecret: expect.any(String) } });
    expect((await call("GET", "/clinic/bot-credential")).text).not.toContain(reissued.body["webhookSecret"] as string);
    const after = await connection();
    const newSecret = decryptSecret(after.botSecretEnc, key, botSecretAad(clinic.tenantId));
    expect(after.botCredentialId).not.toBe(before.botCredentialId);
    expect(reissued.text).not.toContain(newSecret);
    expect(await authenticateBotCredential(after.botCredentialId, newSecret, new Date())).not.toBeNull();
    expect(await authenticateBotCredential(before.botCredentialId, oldSecret, new Date())).toBeNull();
    expect(await as((tx) => tx.botCredential.count({ where: { revokedAt: null } }))).toBe(1);
  });

  test("the clinic disconnects its own number: the row goes, the credential is revoked, the number is freed, and it may connect again", async () => {
    expect(await call("POST", "/whatsapp/connection/disconnect")).toMatchObject({ status: 200, body: { disconnected: true } });
    expect(await as((tx) => tx.whatsAppConnection.count())).toBe(0);
    expect(await liveCredentials()).toBe(0);
    expect(await numberClaim()).toEqual({ whatsappPhoneNumberId: null, whatsappEnabled: true });
    expect(await call("POST", "/whatsapp/connection/disconnect")).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
    expect(await call("POST", "/whatsapp/connection", SIGNUP)).toMatchObject({ status: 201 });
  });

  test("the operator's disable ends the connection, revokes the credential and clears the flag together, and tells the clinic's admins", async () => {
    expect(await as((tx) => tx.whatsAppConnection.count())).toBe(1);
    expect(await setEnabled(false, "subscription ended")).toMatchObject({ status: 200, body: { enabled: false } });
    expect(await as((tx) => tx.whatsAppConnection.count())).toBe(0);
    expect(await liveCredentials()).toBe(0);
    expect(await as((tx) => tx.membership.count({ where: { role: "AI_AGENT", status: "ACTIVE" } }))).toBe(0);
    expect(await numberClaim()).toEqual({ whatsappPhoneNumberId: null, whatsappEnabled: false });
    expect((await call("GET", "/operator-messages")).text).toContain("subscription ended");
    expect(await call("POST", "/whatsapp/connection", SIGNUP)).toMatchObject({ status: 400, body: { reason: "WHATSAPP_NOT_ENABLED" } });
  });

  test("social links are HTTPS only, read back, and cleared with null", async () => {
    expect(await call("PUT", "/clinic/social-links", { facebookUrl: "http://facebook.com/x" })).toMatchObject({ status: 400, body: { code: "INVALID_FIELD" } });
    expect(await call("PUT", "/clinic/social-links", { facebookUrl: "https://facebook.com/x", googleUrl: "https://g.page/x" })).toMatchObject({ status: 200 });
    expect((await call("PUT", "/clinic/social-links", { googleUrl: null })).body).toEqual({ facebookUrl: "https://facebook.com/x", instagramUrl: null, googleUrl: null });
    expect((await call("GET", "/clinic/social-links")).body).toEqual({ facebookUrl: "https://facebook.com/x", instagramUrl: null, googleUrl: null });
  });
});
