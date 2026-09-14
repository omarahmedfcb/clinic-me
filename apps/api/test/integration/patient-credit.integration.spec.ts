import { randomUUID } from "node:crypto";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { writeChargeForVisit } from "../../src/modules/billing/charge-from-visit.ts";
import { recordPayment } from "../../src/modules/billing/desk.ts";
import {
  applyCreditToCharge,
  getCreditLedger,
  refundCredit,
} from "../../src/modules/billing/patient-credit.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

/**
 * Clinic credit — ruling 5, Phase 5 PR 12.
 *
 * **An unallocated payment or an overpayment becomes credit; credit settles the next charge; it is
 * refundable on request with a reason; it is never forfeited.** The last of those is the one that
 * cannot be shown by a happy path, so it is proven the other way: nothing can edit or delete a
 * movement, and nothing can drive a balance below zero.
 */

describe("clinic credit", () => {
  let clinic: ClinicFixture;

  const reception = () => ({
    tenantId: clinic.tenantId,
    actor: actorFor(clinic.userId),
    role: "RECEPTIONIST" as const,
    membershipId: clinic.membershipId,
  });

  /**
   * A visit with a charge of `subtotalMinor`, which is what a patient owes before anything else.
   *
   * Each one takes its own slot: `no_double_booking` is a real exclusion constraint and two fixtures
   * sharing an hour is a collision, not a test failure worth debugging twice.
   */
  let nextSlotHour = 8;
  async function chargeFor(subtotalMinor: number): Promise<{ chargeId: string; visitId: string }> {
    const hour = nextSlotHour++;
    return withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      const appointmentId = randomUUID();
      const start = new Date(`2027-04-01T${String(hour).padStart(2, "0")}:00:00Z`);
      await tx.appointment.create({
        data: injected({
          id: appointmentId,
          patientId: clinic.patientId,
          doctorId: clinic.doctorId,
          serviceId: clinic.serviceId,
          scheduledStart: start,
          scheduledEnd: new Date(start.getTime() + 30 * 60_000),
          status: "COMPLETED",
          source: "RECEPTION",
          createdBy: clinic.userId,
          updatedBy: clinic.userId,
        }),
      });

      const visitId = randomUUID();
      await tx.visit.create({
        data: injected({
          id: visitId,
          appointmentId,
          patientId: clinic.patientId,
          doctorId: clinic.doctorId,
          status: "COMPLETED",
          createdBy: clinic.userId,
        }),
      });

      const chargeId = randomUUID();
      await tx.visitCharge.create({
        data: injected({ id: chargeId, visitId, patientId: clinic.patientId, subtotalMinor }),
      });
      return { chargeId, visitId };
    });
  }

  const balanceOf = async (): Promise<number> => {
    const result = await getCreditLedger(reception(), clinic.patientId);
    return result.ok ? result.value.balanceMinor : -1;
  };

  /**
   * Credit from an unallocated payment, for a test that needs some to spend.
   *
   * Each test makes its own rather than relying on an earlier one's leftovers: three separate specs
   * in this session broke because a test depended on a balance another test happened to leave.
   */
  const giveCredit = async (amountMinor: number): Promise<void> => {
    const result = await recordPayment(
      reception(),
      { chargeId: null, patientId: clinic.patientId, appointmentId: null, amountMinor, method: "CASH" },
      new Date(),
    );
    expect(result.ok).toBe(true);
  };

  /**
   * A visit with one procedure, ready for completion to price it — the real path, unlike
   * `chargeFor`, which writes a charge directly because those tests are about the ledger.
   */
  async function visitReadyToComplete(
    hour: number,
    priceMinor: number,
  ): Promise<{ visitId: string; appointmentId: string }> {
    return withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      const start = new Date(`2027-04-02T${String(hour).padStart(2, "0")}:00:00Z`);
      const appointment = await tx.appointment.create({
        data: injected({
          id: randomUUID(),
          patientId: clinic.patientId,
          doctorId: clinic.doctorId,
          serviceId: clinic.serviceId,
          scheduledStart: start,
          scheduledEnd: new Date(start.getTime() + 30 * 60_000),
          status: "COMPLETED",
          source: "RECEPTION",
          createdBy: clinic.userId,
          updatedBy: clinic.userId,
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
          unitPriceMinor: priceMinor,
          source: "RECEPTION",
          recordedByUserId: clinic.userId,
        }),
      });
      return { visitId: visit.id, appointmentId: appointment.id };
    });
  }

  const completeVisit = async (visitId: string, appointmentId: string): Promise<string> =>
    withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      const chargeId = await writeChargeForVisit(tx, visitId, clinic.patientId, appointmentId, {
        actor: actorFor(clinic.userId),
      });
      return chargeId as string;
    });

  const chargeBalance = async (chargeId: string): Promise<number> =>
    withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      const rows = await tx.$queryRaw<{ balance_minor: number }[]>`
        SELECT balance_minor FROM visit_charge_balances WHERE charge_id = ${chargeId}::uuid`;
      return rows[0]?.balance_minor ?? 0;
    });

  beforeAll(async () => {
    clinic = await seedClinic();
  });

  afterAll(async () => {
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("a payment with no charge is credit in full", async () => {
    const before = await balanceOf();
    const result = await recordPayment(
      reception(),
      { chargeId: null, patientId: clinic.patientId, appointmentId: null, amountMinor: 20_000, method: "CASH" },
      new Date(),
    );
    expect(result.ok).toBe(true);

    // Money that settled nothing is the patient's, not the clinic's windfall.
    expect(await balanceOf()).toBe(before + 20_000);
  });

  test("an overpayment is taken, and the excess becomes credit rather than a refusal", async () => {
    // This used to be `PAYMENT_EXCEEDS_BALANCE`. Ruling 5 replaced the refusal: the clinic keeps the
    // money and the patient keeps the claim on it.
    const { chargeId } = await chargeFor(30_000);
    const before = await balanceOf();

    const result = await recordPayment(
      reception(),
      { chargeId, patientId: clinic.patientId, appointmentId: null, amountMinor: 50_000, method: "CASH" },
      new Date(),
    );
    expect(result.ok).toBe(true);

    expect(await balanceOf()).toBe(before + 20_000);
    // **Exactly zero, not negative.** The balance view subtracts the credited part of the receipt,
    // which is the reconciliation the two tables need.
    expect(await chargeBalance(chargeId)).toBe(0);
  });

  test("credit settles a later charge, and can be spent in parts", async () => {
    const { chargeId } = await chargeFor(12_000);
    await giveCredit(12_000);
    const before = await balanceOf();
    expect(before).toBeGreaterThanOrEqual(12_000);

    const first = await applyCreditToCharge(reception(), { chargeId, amountMinor: 5_000 });
    expect(first.ok).toBe(true);
    expect(await chargeBalance(chargeId)).toBe(7_000);

    // Partial application is the reason this is a ledger rather than an unallocated payment row:
    // one payment row has one amount and one charge, and cannot be spent twice.
    const second = await applyCreditToCharge(reception(), { chargeId, amountMinor: 7_000 });
    expect(second.ok).toBe(true);
    expect(await chargeBalance(chargeId)).toBe(0);
    expect(await balanceOf()).toBe(before - 12_000);
  });

  test("spending more than the balance is refused with the balance in the sentence", async () => {
    const { chargeId } = await chargeFor(999_999);
    const available = await balanceOf();

    const result = await applyCreditToCharge(reception(), { chargeId, amountMinor: available + 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("INSUFFICIENT_CREDIT");
    expect(result.params).toMatchObject({ limit: available, actual: available + 1 });
    expect(await balanceOf()).toBe(available);
  });

  test("a refund needs a reason, and the reason is kept", async () => {
    const blank = await refundCredit(reception(), {
      patientId: clinic.patientId,
      amountMinor: 1_000,
      reason: "   ",
    });
    expect(blank.ok).toBe(false);
    if (blank.ok) return;
    expect(blank.code).toBe("REFUND_REASON_REQUIRED");

    const given = await refundCredit(reception(), {
      patientId: clinic.patientId,
      amountMinor: 1_000,
      reason: "المريضة طلبت استرداد الرصيد",
    });
    expect(given.ok).toBe(true);

    const ledger = await getCreditLedger(reception(), clinic.patientId);
    expect(ledger.ok).toBe(true);
    if (!ledger.ok) return;
    const refunded = ledger.value.movements.find((row) => row.movement === "REFUNDED");
    expect(refunded?.reason).toBe("المريضة طلبت استرداد الرصيد");
    expect(refunded?.actorName.length ?? 0).toBeGreaterThan(0);
  });

  test("the ledger reads as a history, newest first, with each movement's counterpart", async () => {
    const ledger = await getCreditLedger(reception(), clinic.patientId);
    expect(ledger.ok).toBe(true);
    if (!ledger.ok) return;

    expect(ledger.value.movements.length).toBeGreaterThan(3);
    expect(new Set(ledger.value.movements.map((row) => row.movement))).toEqual(
      new Set(["CREDIT", "APPLIED", "REFUNDED"]),
    );
    // A credit says which receipt it came from; an application says which bill it settled.
    expect(ledger.value.movements.some((row) => row.movement === "CREDIT" && row.receiptNumber !== null)).toBe(true);
    expect(ledger.value.movements.some((row) => row.movement === "APPLIED" && row.appliedChargeId !== null)).toBe(true);
    // The totals reconcile with the movements, because both come from the same view.
    expect(ledger.value.balanceMinor).toBe(
      ledger.value.creditedMinor - ledger.value.appliedMinor - ledger.value.refundedMinor,
    );
  });

  /**
   * **A pre-payment larger than the bill.** The hole that predated clinic credit: the desk's old
   * overpayment refusal only guarded payments made against an existing charge, and money taken at
   * check-in has no charge to be refused against — so it attached in full at completion and drove
   * the balance negative.
   */
  describe("a pre-payment above the bill", () => {
    test("credits the excess at completion instead of leaving a negative balance", async () => {
      const hour = nextSlotHour++;
      const { visitId, appointmentId } = await visitReadyToComplete(hour, 60_000);

      // 100 taken at check-in, with no charge to point at — Q19's case.
      const early = await recordPayment(
        reception(),
        { chargeId: null, patientId: clinic.patientId, appointmentId, amountMinor: 100_000, method: "CASH" },
        new Date(),
      );
      expect(early.ok).toBe(true);

      const before = await balanceOf();
      const chargeId = await completeVisit(visitId, appointmentId);

      // The bill is settled exactly, never below zero.
      expect(await chargeBalance(chargeId)).toBe(0);
      // And the 40 the patient overpaid is theirs, as credit, rather than a negative number on the
      // clinic's own bill that no screen has a sentence for.
      expect(await balanceOf()).toBe(before + 40_000);
    });

    test("a pre-payment that matches the bill credits nothing", async () => {
      // The control: the ordinary case must not start manufacturing credit.
      const hour = nextSlotHour++;
      const { visitId, appointmentId } = await visitReadyToComplete(hour, 60_000);
      await recordPayment(
        reception(),
        { chargeId: null, patientId: clinic.patientId, appointmentId, amountMinor: 60_000, method: "CASH" },
        new Date(),
      );

      const before = await balanceOf();
      const chargeId = await completeVisit(visitId, appointmentId);

      expect(await chargeBalance(chargeId)).toBe(0);
      expect(await balanceOf()).toBe(before);
    });
  });

  describe("never forfeited, and never overspent — in the database", () => {
    test("a movement cannot be edited", async () => {
      const row = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.findFirstOrThrow({ where: { movement: "CREDIT" }, select: { id: true } }),
      );
      const raw = withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.update({ where: { id: row.id }, data: { amountMinor: 1 } }),
      );
      await expect(raw).rejects.toThrow(/append-only/i);
    });

    test("a movement cannot be deleted, which is what 'never forfeited' rests on", async () => {
      const row = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.findFirstOrThrow({ where: { movement: "CREDIT" }, select: { id: true } }),
      );
      const raw = withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.delete({ where: { id: row.id } }),
      );
      await expect(raw).rejects.toThrow(/append-only/i);
    });

    test("the balance cannot be driven below zero by a direct write", async () => {
      // The application checks first and says something useful; this is what makes it a rule. Two
      // receptionists applying the same credit at once is the case a read-then-write loses silently.
      const raw = withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.create({
          data: injected({
            id: randomUUID(),
            patientId: clinic.patientId,
            movement: "REFUNDED",
            amountMinor: 10_000_000,
            reason: "a refund larger than the balance",
            actorUserId: clinic.userId,
          }),
        }),
      );
      await expect(raw).rejects.toThrow(/negative credit balance/i);
    });

    test("a credit must say which payment it came from", async () => {
      const raw = withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.create({
          data: injected({
            id: randomUUID(),
            patientId: clinic.patientId,
            movement: "CREDIT",
            amountMinor: 100,
            actorUserId: clinic.userId,
          }),
        }),
      );
      await expect(raw).rejects.toThrow(/patient_credits_credit_has_source/i);
    });

    test("a refund must carry a reason, whatever the caller is", async () => {
      const raw = withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.patientCredit.create({
          data: injected({
            id: randomUUID(),
            patientId: clinic.patientId,
            movement: "REFUNDED",
            amountMinor: 100,
            actorUserId: clinic.userId,
          }),
        }),
      );
      await expect(raw).rejects.toThrow(/patient_credits_refund_has_reason/i);
    });
  });
});
