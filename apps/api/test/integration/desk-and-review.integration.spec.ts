import { randomUUID } from "node:crypto";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { writeChargeForVisit } from "../../src/modules/billing/charge-from-visit.ts";
import { applyDiscount, getDeskCharge, recordPayment } from "../../src/modules/billing/desk.ts";
import { listReviewQueue, reviewChargeLine } from "../../src/modules/billing/review-queue.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

/**
 * The review queue and the desk — Phase 5 PR 8 and PR 9.
 *
 * Three guards the plan names, and one the founder added:
 *
 *   - a line leaves the queue only when a decision is recorded against it, never by being edited out;
 *   - a discount above the ceiling is refused to reception and allowed to an owner or admin;
 *   - **Q19** — a payment taken before the visit completes is accepted with no charge to point at,
 *     and settles the charge when it appears.
 */

const CASH = "CASH" as const;

async function visitReadyToComplete(
  clinic: ClinicFixture,
  priceOverride: number | null,
  source: "RECEPTION" | "DOCTOR" = "RECEPTION",
) {
  return withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
    const appointment = await tx.appointment.create({
      data: injected({
        id: randomUUID(),
        patientId: clinic.patientId,
        doctorId: clinic.doctorId,
        serviceId: clinic.serviceId,
        scheduledStart: new Date("2027-07-05T09:00:00Z"),
        scheduledEnd: new Date("2027-07-05T09:30:00Z"),
        status: "COMPLETED",
        source: "RECEPTION",
        createdBy: clinic.userId,
        updatedBy: clinic.userId,
        allowOverlap: true,
      }),
      select: { id: true },
    });
    const visit = await tx.visit.create({
      data: injected({
        id: randomUUID(),
        patientId: clinic.patientId,
        doctorId: clinic.doctorId,
        appointmentId: appointment.id,
        status: "COMPLETED",
        createdBy: clinic.userId,
      }),
      select: { id: true },
    });
    await tx.visitProcedure.create({
      data: injected({
        id: randomUUID(),
        visitId: visit.id,
        serviceId: clinic.serviceId,
        quantity: 1,
        unitPriceMinor: priceOverride,
        source,
        recordedByUserId: clinic.userId,
      }),
    });
    return { appointmentId: appointment.id, visitId: visit.id };
  });
}

const complete = async (clinic: ClinicFixture, visitId: string, appointmentId: string) =>
  withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
    writeChargeForVisit(tx, visitId, clinic.patientId, appointmentId),
  );

describe("the review queue and the desk", () => {
  let clinic: ClinicFixture;
  const caller = () => ({ tenantId: clinic.tenantId, actor: actorFor(clinic.userId) });

  beforeAll(async () => {
    clinic = await seedClinic();
    // A priced service, so a procedure with no override still produces a charge worth discounting.
    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      await tx.service.update({ where: { id: clinic.serviceId }, data: { priceMinor: 100_000 } });
    });
  });

  afterAll(async () => {
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  describe("the review queue", () => {
    test("a line the doctor priced arrives in the queue; a catalogue line does not", async () => {
      // Ruling 2: the doctor prices the line and the invoice proceeds; admin decides afterwards.
      // A line priced from the catalogue is what the clinic already agreed to charge.
      const doctorPriced = await visitReadyToComplete(clinic, 70_000, "DOCTOR");
      await complete(clinic, doctorPriced.visitId, doctorPriced.appointmentId);

      const fromCatalogue = await visitReadyToComplete(clinic, null, "RECEPTION");
      await complete(clinic, fromCatalogue.visitId, fromCatalogue.appointmentId);

      const queue = await listReviewQueue(caller());
      expect({
        doctorPriced: queue.some((entry) => entry.visitId === doctorPriced.visitId),
        fromCatalogue: queue.some((entry) => entry.visitId === fromCatalogue.visitId),
      }).toEqual({ doctorPriced: true, fromCatalogue: false });
    });

    test("approving records who and when, and the line leaves the queue", async () => {
      const queue = await listReviewQueue(caller());
      const entry = queue[0];
      expect(entry).toBeDefined();
      if (entry === undefined) return;

      const result = await reviewChargeLine(caller(), entry.lineId, {}, new Date("2027-07-06T10:00:00Z"));
      expect(result.ok).toBe(true);

      const line = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.visitChargeLine.findFirstOrThrow({
          where: { id: entry.lineId },
          select: { needsReview: true, reviewedByUserId: true, reviewedAt: true },
        }),
      );
      // **The guard.** Not merely "it left the queue" — a decision is recorded against it.
      expect({
        needsReview: line.needsReview,
        reviewedBy: line.reviewedByUserId,
        reviewed: line.reviewedAt?.toISOString(),
      }).toEqual({
        needsReview: false,
        reviewedBy: clinic.userId,
        reviewed: "2027-07-06T10:00:00.000Z",
      });

      // And it is gone from the queue the next admin opens.
      const after = await listReviewQueue(caller());
      expect(after.some((row) => row.lineId === entry.lineId)).toBe(false);
    });

    test("correcting a price keeps what the doctor entered, and moves the subtotal", async () => {
      const { visitId, appointmentId } = await visitReadyToComplete(clinic, 80_000, "DOCTOR");
      await complete(clinic, visitId, appointmentId);

      const entry = (await listReviewQueue(caller())).find((row) => row.visitId === visitId);
      expect(entry).toBeDefined();
      if (entry === undefined) return;

      const result = await reviewChargeLine(
        caller(),
        entry.lineId,
        { correctedPriceMinor: 45_000 },
        new Date(),
      );
      expect(result).toMatchObject({ ok: true, value: { unitPriceMinor: 45_000, subtotalMinor: 45_000 } });

      const line = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.visitChargeLine.findFirstOrThrow({
          where: { id: entry.lineId },
          select: { unitPriceMinor: true, priceBeforeReviewMinor: true },
        }),
      );
      // Never overwritten without trace: the figure the doctor entered survives the correction.
      expect(line).toEqual({ unitPriceMinor: 45_000, priceBeforeReviewMinor: 80_000 });
    });

    test("a line cannot be reviewed twice", async () => {
      const entry = (await listReviewQueue(caller()))[0];
      if (entry === undefined) {
        // Nothing queued is a legitimate state; the assertion below needs a subject.
        const fresh = await visitReadyToComplete(clinic, 55_000, "DOCTOR");
        await complete(clinic, fresh.visitId, fresh.appointmentId);
      }
      const queued = (await listReviewQueue(caller()))[0];
      if (queued === undefined) return;

      await reviewChargeLine(caller(), queued.lineId, {}, new Date());
      const again = await reviewChargeLine(caller(), queued.lineId, {}, new Date());
      expect(again).toEqual({ ok: false, code: "ALREADY_DECIDED", params: {} });
    });
  });

  describe("the desk", () => {
    test("the charge shows its lines, its ceiling and its balance", async () => {
      const { visitId, appointmentId } = await visitReadyToComplete(clinic, 100_000);
      const chargeId = await complete(clinic, visitId, appointmentId);
      const desk = await getDeskCharge(caller(), chargeId as string);

      expect(desk).toMatchObject({
        ok: true,
        value: { subtotalMinor: 100_000, patientShareMinor: 100_000, balanceMinor: 100_000 },
      });
      if (!desk.ok) return;
      expect(desk.value.lines).toHaveLength(1);
      // 10% of 100,000 is 10,000; the flat ceiling is 5,000. The desk is told the lower.
      expect(desk.value.discountCeilingMinor).toBe(5_000);
    });

    test("reception may discount within the ceiling and not above it", async () => {
      const { visitId, appointmentId } = await visitReadyToComplete(clinic, 100_000);
      const chargeId = (await complete(clinic, visitId, appointmentId)) as string;

      const within = await applyDiscount(
        { ...caller(), role: "RECEPTIONIST" },
        chargeId,
        { discountMinor: 5_000, reason: "goodwill" },
      );
      expect(within.ok).toBe(true);

      const above = await applyDiscount(
        { ...caller(), role: "RECEPTIONIST" },
        chargeId,
        { discountMinor: 20_000, reason: "goodwill" },
      );
      expect(above).toEqual({
        ok: false,
        code: "DISCOUNT_ABOVE_CEILING",
        params: { limit: 5_000, actual: 20_000 },
      });
    });

    test("an owner may discount above it, and is recorded as having allowed it", async () => {
      const { visitId, appointmentId } = await visitReadyToComplete(clinic, 100_000);
      const chargeId = (await complete(clinic, visitId, appointmentId)) as string;

      const result = await applyDiscount(
        { ...caller(), role: "OWNER" },
        chargeId,
        { discountMinor: 20_000, reason: "long-standing patient" },
      );
      expect(result.ok).toBe(true);

      const charge = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.visitCharge.findFirstOrThrow({
          where: { id: chargeId },
          select: { discountMinor: true, discountAuthorisedByUserId: true },
        }),
      );
      expect(charge).toEqual({ discountMinor: 20_000, discountAuthorisedByUserId: clinic.userId });
    });

    test("part-payments by different methods each get a receipt, and the balance falls", async () => {
      const { visitId, appointmentId } = await visitReadyToComplete(clinic, 100_000);
      const chargeId = (await complete(clinic, visitId, appointmentId)) as string;

      for (const [amount, method] of [
        [40_000, CASH],
        [60_000, "INSTAPAY" as const],
      ] as const) {
        const receipt = await recordPayment(
          caller(),
          { chargeId, patientId: clinic.patientId, appointmentId, amountMinor: amount, method },
          new Date(),
        );
        expect(receipt.ok).toBe(true);
      }

      const desk = await getDeskCharge(caller(), chargeId);
      expect(desk).toMatchObject({ ok: true, value: { paidMinor: 100_000, balanceMinor: 0 } });
      if (!desk.ok) return;
      expect(desk.value.receipts).toHaveLength(2);
      // Every receipt carries its own number, which is what the printed sheet shows.
      expect(new Set(desk.value.receipts.map((r) => r.receiptNumber)).size).toBe(2);
      expect(desk.value.receipts.map((r) => r.method).sort()).toEqual(["CASH", "INSTAPAY"]);
    });

    test("Q19: a payment before the visit completes settles the charge when it appears", async () => {
      // **The founder's guard.** The money arrives at check-in, with no charge to point at.
      const { visitId, appointmentId } = await visitReadyToComplete(clinic, 100_000);

      const early = await recordPayment(
        caller(),
        {
          chargeId: null,
          patientId: clinic.patientId,
          appointmentId,
          amountMinor: 30_000,
          method: CASH,
        },
        new Date(),
      );
      expect(early.ok).toBe(true);

      // It is a receipt already: numbered, dated, and belonging to nothing.
      const unallocated = await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) =>
        tx.payment.findFirstOrThrow({
          where: { appointmentId },
          select: { chargeId: true, receiptNumber: true },
        }),
      );
      expect(unallocated.chargeId).toBeNull();
      expect(unallocated.receiptNumber).toBeGreaterThan(0);

      // The visit completes. Nothing recalculates anything.
      const chargeId = (await complete(clinic, visitId, appointmentId)) as string;

      const desk = await getDeskCharge(caller(), chargeId);
      expect(desk).toMatchObject({
        ok: true,
        value: { paidMinor: 30_000, balanceMinor: 70_000 },
      });
      if (!desk.ok) return;
      expect(desk.value.receipts).toHaveLength(1);
    });

    test("a pre-payment for one appointment does not settle another", async () => {
      // Matched on the appointment, not the patient: somebody who pre-paid for Tuesday has not paid
      // for Thursday, and settling Thursday with Tuesday's money is a decision nobody asked for.
      const tuesday = await visitReadyToComplete(clinic, 100_000);
      await recordPayment(
        caller(),
        {
          chargeId: null,
          patientId: clinic.patientId,
          appointmentId: tuesday.appointmentId,
          amountMinor: 25_000,
          method: CASH,
        },
        new Date(),
      );

      const thursday = await visitReadyToComplete(clinic, 100_000);
      const thursdayCharge = (await complete(clinic, thursday.visitId, thursday.appointmentId)) as string;

      const desk = await getDeskCharge(caller(), thursdayCharge);
      expect(desk).toMatchObject({ ok: true, value: { paidMinor: 0, balanceMinor: 100_000 } });
    });
  });
});
