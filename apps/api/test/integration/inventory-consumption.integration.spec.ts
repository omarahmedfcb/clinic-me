// INVENTORY-DESIGN §3, §5: a completed visit's consumables draw from its branch earliest expiry first, expired batches skipped; what
// stock cannot cover is a SHORTFALL and completion is never refused; a retried completion draws nothing twice.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { todayInClinic } from "../../src/common/clinic-time.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { addDays } from "../../src/modules/appointments/domain/zoned-time.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { consumeForVisit } from "../../src/modules/inventory/consumption.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("consumables drawn at visit completion (INVENTORY-DESIGN §3, §5)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctor = "";
  let desk = "";
  let deskUser = "";
  let today = "";
  let daysBack = 0;
  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = (token: string, method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

  const item = async (name: string) => {
    const id = randomUUID();
    await as((tx) => tx.inventoryItem.create({ data: injected({ id, name, unit: "piece" }) }));
    return id;
  };
  /** A batch stocked by an adjustment, so its expiry and arrival are the test's to choose. */
  const batch = async (itemId: string, quantity: number, expiryDate: string | null) => {
    const id = randomUUID();
    await as(async (tx) => {
      await tx.stockBatch.create({ data: injected({ id, itemId, branchId: clinic.branchId, quantity, unitPriceMinor: 100, expiryDate: expiryDate === null ? null : new Date(`${expiryDate}T00:00:00Z`) }) });
      await tx.stockMovement.create({ data: injected({ id: randomUUID(), batchId: id, itemId, branchId: clinic.branchId, kind: "ADJUSTMENT", quantity, reason: "opening count", createdByUserId: clinic.userId }) });
    });
    return id;
  };
  const remaining = (id: string) => as((tx) => tx.stockBatch.findUniqueOrThrow({ where: { id }, select: { remaining: true } })).then((b) => b.remaining);
  const movements = (visitId: string) => as((tx) => tx.stockMovement.findMany({ where: { visitId }, orderBy: { createdAt: "asc" }, select: { kind: true, quantity: true, batchId: true } }));

  async function visitWith(lines: { itemId: string; quantity: number }[]) {
    const appointmentId = randomUUID();
    daysBack += 1;
    const start = new Date(Date.now() - daysBack * 86_400_000);
    await as((tx) => tx.appointment.create({ data: injected({ id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId,
      serviceId: clinic.serviceId, scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
      createdBy: clinic.userId, updatedBy: clinic.userId }) }));
    const draft = await call(doctor, "POST", `/appointments/${appointmentId}/visit/draft`);
    expect(draft.status).toBe(201);
    const { id, revision } = (await draft.json()) as { id: string; revision: number };
    expect((await call(doctor, "PUT", `/appointments/${appointmentId}/visit/${id}/consumables`, { lines })).status).toBe(200);
    return { appointmentId, visitId: id, revision };
  }
  const complete = (v: { appointmentId: string; visitId: string; revision: number }) =>
    call(doctor, "POST", `/appointments/${v.appointmentId}/visit/${v.visitId}/complete`, { expectedRevision: v.revision });

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    const { timezone } = await as((tx) => tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { timezone: true } }));
    today = todayInClinic(timezone);
    doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    deskUser = await createTestUser();
    const deskMembership = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: deskMembership, userId: deskUser, role: "RECEPTIONIST", status: "ACTIVE" }) }));
    desk = await issueAccessToken({ sub: deskUser, membershipId: deskMembership, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await deleteTestUser(deskUser);
  });

  test("consumption draws the earliest expiry first and skips an expired batch, even one expiring earliest", async () => {
    const gloves = await item("Gloves");
    const expired = await batch(gloves, 5, addDays(today, -1));
    const later = await batch(gloves, 10, addDays(today, 90));
    const expiringToday = await batch(gloves, 2, today);
    const undated = await batch(gloves, 10, null);
    const visit = await visitWith([{ itemId: gloves, quantity: 4 }]);
    expect((await complete(visit)).status).toBe(201);
    expect(await movements(visit.visitId)).toEqual([
      { kind: "CONSUMPTION", quantity: -2, batchId: expiringToday },
      { kind: "CONSUMPTION", quantity: -2, batchId: later },
    ]);
    expect([await remaining(expired), await remaining(expiringToday), await remaining(later), await remaining(undated)]).toEqual([5, 0, 8, 10]);
  });

  test("a shortfall is recorded and never refuses completion; on-hand reads negative until covered", async () => {
    const gauze = await item("Gauze");
    const only = await batch(gauze, 1, null);
    const visit = await visitWith([{ itemId: gauze, quantity: 3 }]);
    const done = await complete(visit);
    expect(done.status).toBe(201);
    expect(await movements(visit.visitId)).toEqual([
      { kind: "CONSUMPTION", quantity: -1, batchId: only },
      { kind: "SHORTFALL", quantity: -2, batchId: null },
    ]);
    const onHand = await as((tx) => tx.stockMovement.aggregate({ where: { itemId: gauze, branchId: clinic.branchId }, _sum: { quantity: true } }));
    expect(onHand._sum.quantity).toBe(-2);
    const status = await as((tx) => tx.visit.findUniqueOrThrow({ where: { id: visit.visitId }, select: { status: true } }));
    expect(status.status).toBe("COMPLETED");
  });

  test("a retried completion draws nothing twice, and a completed visit's consumables are frozen", async () => {
    const swab = await item("Swab");
    await batch(swab, 10, null);
    const visit = await visitWith([{ itemId: swab, quantity: 2 }]);
    expect((await complete(visit)).status).toBe(201);
    const retry = await complete(visit);
    expect(retry.status).toBeGreaterThanOrEqual(400);
    expect(await movements(visit.visitId)).toHaveLength(1);
    const edit = await call(doctor, "PUT", `/appointments/${visit.appointmentId}/visit/${visit.visitId}/consumables`, { lines: [{ itemId: swab, quantity: 9 }] });
    expect(edit.status).toBe(409);
    expect(await as((tx) => tx.visitConsumable.findMany({ where: { visitId: visit.visitId }, select: { quantity: true } }))).toEqual([{ quantity: 2 }]);
    await expect(as((tx) => tx.visitConsumable.updateMany({ where: { visitId: visit.visitId }, data: { quantity: 9 } }))).rejects.toThrow(/visit_consumables_frozen/);
  });

  test("two draws at once on the last unit: one takes it, the other records a shortfall, and neither fails", async () => {
    const plaster = await item("Last plaster");
    const last = await batch(plaster, 1, null);
    const [first, second] = [await visitWith([{ itemId: plaster, quantity: 1 }]), await visitWith([{ itemId: plaster, quantity: 1 }])];
    const draw = (visitId: string, holdMs: number) => as(async (tx) => {
      await consumeForVisit(tx, { visitId, branchId: clinic.branchId, userId: clinic.userId, today });
      await new Promise((resolve) => setTimeout(resolve, holdMs));
    });
    const holding = draw(first.visitId, 800);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await Promise.all([holding, draw(second.visitId, 0)]);
    const kinds = [...(await movements(first.visitId)), ...(await movements(second.visitId))].map((m) => m.kind).sort();
    expect(kinds).toEqual(["CONSUMPTION", "SHORTFALL"]);
    expect(await remaining(last)).toBe(0);
  });

  test("the picker says whether the branch holds stock, never a price; reception never reaches it", async () => {
    const stocked = await item("Mask");
    await batch(stocked, 3, null);
    const empty = await item("Plaster");
    const visit = await visitWith([]);
    const read = (await (await call(doctor, "GET", `/appointments/${visit.appointmentId}/visit/${visit.visitId}/consumables`)).json()) as
      { items: { id: string; inStock: boolean }[] };
    expect(read.items.find((i) => i.id === stocked)).toMatchObject({ inStock: true });
    expect(read.items.find((i) => i.id === empty)).toMatchObject({ inStock: false });
    expect(JSON.stringify(read)).not.toMatch(/price/i);
    expect((await call(desk, "GET", `/appointments/${visit.appointmentId}/visit/${visit.visitId}/consumables`)).status).toBe(403);
  });
});
