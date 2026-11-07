// G1b: the operator's clinic list filters on facts read across clinics without binding one, counts what it returns, and is
// operator-only. Two clinics differing on every filter; a unique name scopes the search away from other specs' clinics.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { uuidv7 } from "uuidv7";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withPlatformActor, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("the clinic list (G1b)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let a: ClinicFixture;
  let b: ClinicFixture;
  let operatorId = "";
  let token = "";
  const tag = `g1b-${randomUUID().slice(0, 8)}`;

  const list = async (params: Record<string, string> = {}, bearer = token) => {
    const response = await fetch(`${baseUrl}/platform/clinic-list?${new URLSearchParams({ q: tag, ...params })}`, { headers: { authorization: `Bearer ${bearer}` } });
    return { status: response.status, body: (await response.json().catch(() => null)) as { count: number; clinics: { tenantId: string; [key: string]: unknown }[] } };
  };
  const ids = async (params: Record<string, string>) => (await list(params)).body.clinics.map((row) => row.tenantId).sort();

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    [a, b] = [await seedClinic(), await seedClinic()];
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    token = await issuePlatformToken(operatorId, "full");
    const operator = actorFor(operatorId);
    await withTenant(a.tenantId, actorFor(a.userId), async (tx) => {
      await tx.tenant.update({ where: { id: a.tenantId }, data: { name: `${tag} Alpha`, timezone: "Africa/Cairo", maxDoctors: 2 } });
      await tx.doctorSpecialty.create({ data: injected({ id: uuidv7(), doctorId: a.doctorId, code: "DERMATOLOGY", position: 1 }) });
      await tx.branch.create({ data: injected({ id: randomUUID(), name: "second", address: "Giza", phone: "+201000000001", receiptPrefix: "G1B", invoicePrefix: "G1B" }) });
    });
    // Only the operator, with no clinic bound, may switch WhatsApp on (a database guard).
    await withPlatformActor(operator, (tx) => tx.tenant.update({ where: { id: a.tenantId }, data: { whatsappEnabled: true } }));
    await withTenant(b.tenantId, actorFor(b.userId), (tx) => tx.tenant.update({ where: { id: b.tenantId }, data: { name: `${tag} Beta`, timezone: "Africa/Cairo", status: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "test" } }));
    await withPlatformActor(operator, async (tx) => {
      await tx.platformClinicFile.create({ data: { id: uuidv7(), tenantId: a.tenantId, accountStatus: "ACTIVE", city: "Giza", salesOwnerUserId: operatorId, subscriptionStartsOn: new Date("2026-01-01"), renewalOn: new Date("2099-12-31") } });
      await tx.platformClinicFile.create({ data: { id: uuidv7(), tenantId: b.tenantId, accountStatus: "ACTIVE", city: "Cairo", subscriptionStartsOn: new Date("2026-01-01"), renewalOn: new Date("2026-02-01") } });
    });
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(a);
    await teardownClinic(b);
    await deleteTestUser(operatorId);
  });

  test("the search finds both, counted, each row the list's view of the clinic", async () => {
    const all = await list();
    expect(all.status).toBe(200);
    expect(all.body.count).toBe(2);
    expect(all.body.clinics.find((row) => row.tenantId === a.tenantId)).toMatchObject({
      status: "ACTIVE", subscription: { state: "RUNNING", endsOn: "2099-12-31" }, size: { package: 1, maxDoctors: 2, activeDoctors: 1 },
      whatsappEnabled: true, whatsappConnected: false, activeBranches: 2, specialties: ["DERMATOLOGY"], city: "Giza", accountOwner: { userId: operatorId },
    });
  });

  test.each([
    [{ status: "SUSPENDED" }, "b"],
    [{ subscription: "ENDED" }, "b"],
    [{ subscription: "RUNNING" }, "a"],
    [{ whatsapp: "ENABLED" }, "a"],
    [{ branches: "MULTI" }, "a"],
    [{ branches: "SINGLE" }, "b"],
    [{ specialty: "DERMATOLOGY" }, "a"],
    [{ city: "cairo" }, "b"],
  ])("%j keeps only %s", async (params, which) => {
    expect(await ids(params)).toEqual([(which === "a" ? a : b).tenantId]);
  });

  test("the account owner filter, and a filter nothing matches is an empty, counted list", async () => {
    expect(await ids({ accountOwner: operatorId })).toEqual([a.tenantId]);
    expect((await list({ whatsapp: "CONNECTED" })).body).toEqual({ count: 0, clinics: [] });
  });

  test("an unknown filter value is refused, and the list is the operator's only", async () => {
    expect((await list({ subscription: "SOON" })).status).toBe(400);
    expect((await list({ colour: "red" })).status).toBe(400);
    expect((await list({}, "not-a-token")).status).toBe(401);
  });
});
