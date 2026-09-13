// Clinic credit — ruling 5. A ledger of movements; the balance is a view, never a stored number.
// Unallocated money and overpayments become credit, credit settles later charges, refunds say why.

import { randomUUID } from "node:crypto";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";

export type CreditRefusal =
  | "NOT_FOUND"
  | "INSUFFICIENT_CREDIT"
  | "REFUND_REASON_REQUIRED"
  | "AMOUNT_NOT_POSITIVE";

export type CreditResult<T> = { ok: true; value: T } | { ok: false; code: CreditRefusal; params: RefusalParams };

export interface CreditMovementRow {
  id: string;
  movement: "CREDIT" | "APPLIED" | "REFUNDED";
  amountMinor: number;
  reason: string | null;
  actorName: string;
  /** The receipt this credit came from, when it came from one. */
  receiptNumber: number | null;
  appliedChargeId: string | null;
  at: string;
}

export interface CreditLedger {
  patientId: string;
  balanceMinor: number;
  creditedMinor: number;
  appliedMinor: number;
  refundedMinor: number;
  movements: CreditMovementRow[];
}

const MOVEMENT_ROW = {
  id: true,
  movement: true,
  amountMinor: true,
  reason: true,
  appliedChargeId: true,
  createdAt: true,
  actorUser: { select: { fullName: true } },
  sourcePayment: { select: { receiptNumber: true } },
} as const;

/**
 * The balance, read from the view rather than summed here.
 *
 * Two readers of the same number must not disagree, and the view is what the solvency trigger and
 * `visit_charge_balances` are both written against.
 */
async function balanceOf(tx: TransactionClient, patientId: string): Promise<{
  balanceMinor: number;
  creditedMinor: number;
  appliedMinor: number;
  refundedMinor: number;
}> {
  const rows = await tx.$queryRaw<
    { balance_minor: number; credited_minor: number; applied_minor: number; refunded_minor: number }[]
  >`SELECT balance_minor, credited_minor, applied_minor, refunded_minor
      FROM patient_credit_balances WHERE patient_id = ${patientId}::uuid`;
  const row = rows[0];
  return {
    balanceMinor: row?.balance_minor ?? 0,
    creditedMinor: row?.credited_minor ?? 0,
    appliedMinor: row?.applied_minor ?? 0,
    refundedMinor: row?.refunded_minor ?? 0,
  };
}

/** The ledger a patient card and the desk both show: the balance, and how it got there. */
export async function getCreditLedger(
  caller: CallerContext,
  patientId: string,
): Promise<CreditResult<CreditLedger>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } });
    if (patient === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "patient" as const } };
    }

    const totals = await balanceOf(tx, patientId);
    const rows = await tx.patientCredit.findMany({
      where: { patientId },
      select: MOVEMENT_ROW,
      orderBy: { createdAt: "desc" },
    });

    return {
      ok: true as const,
      value: {
        patientId,
        ...totals,
        movements: rows.map((row) => ({
          id: row.id,
          movement: row.movement,
          amountMinor: row.amountMinor,
          reason: row.reason,
          actorName: row.actorUser.fullName,
          receiptNumber: row.sourcePayment?.receiptNumber ?? null,
          appliedChargeId: row.appliedChargeId,
          at: row.createdAt.toISOString(),
        })),
      },
    };
  });
}

/**
 * Turns money that settled nothing into credit.
 *
 * Called by the desk in the same transaction as the payment it came from, which is why it takes a
 * `tx`: a receipt written and a credit that failed to follow it would be money the clinic has and
 * the patient cannot see.
 */
export async function creditFromPayment(
  tx: TransactionClient,
  input: { patientId: string; paymentId: string; amountMinor: number; actorUserId: string; reason: string },
): Promise<void> {
  if (input.amountMinor <= 0) return;
  await tx.patientCredit.create({
    data: injected({
      id: randomUUID(),
      patientId: input.patientId,
      movement: "CREDIT",
      amountMinor: input.amountMinor,
      reason: input.reason,
      actorUserId: input.actorUserId,
      sourcePaymentId: input.paymentId,
    }),
  });
}

/**
 * Spends credit against a charge.
 *
 * **The database decides whether there is enough**, not this function: the solvency trigger sums the
 * ledger inside the transaction, so two receptionists applying the same credit at once cannot both
 * pass a check against the same stale figure. The read below is for the sentence, not the rule.
 */
export async function applyCreditToCharge(
  caller: CallerContext,
  input: { chargeId: string; amountMinor: number },
): Promise<CreditResult<{ appliedMinor: number; balanceMinor: number }>> {
  if (input.amountMinor <= 0) {
    return { ok: false, code: "AMOUNT_NOT_POSITIVE", params: {} };
  }

  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const charge = await tx.visitCharge.findFirst({
      where: { id: input.chargeId },
      select: { id: true, patientId: true },
    });
    if (charge === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "charge" as const } };
    }

    const before = await balanceOf(tx, charge.patientId);
    if (input.amountMinor > before.balanceMinor) {
      return {
        ok: false as const,
        code: "INSUFFICIENT_CREDIT" as const,
        params: { limit: before.balanceMinor, actual: input.amountMinor },
      };
    }

    await tx.patientCredit.create({
      data: injected({
        id: randomUUID(),
        patientId: charge.patientId,
        movement: "APPLIED",
        amountMinor: input.amountMinor,
        actorUserId: caller.actor.userId,
        appliedChargeId: input.chargeId,
      }),
    });

    const after = await balanceOf(tx, charge.patientId);
    return { ok: true as const, value: { appliedMinor: input.amountMinor, balanceMinor: after.balanceMinor } };
  });
}

/**
 * Gives credit back, on request, with a reason.
 *
 * **Never forfeited** is the other half of ruling 5: nothing here expires a balance and nothing
 * deletes a movement, so the only ways credit leaves are settling a bill and being handed back.
 */
export async function refundCredit(
  caller: CallerContext,
  input: { patientId: string; amountMinor: number; reason: string },
): Promise<CreditResult<{ refundedMinor: number; balanceMinor: number }>> {
  if (input.amountMinor <= 0) {
    return { ok: false, code: "AMOUNT_NOT_POSITIVE", params: {} };
  }
  if (input.reason.trim() === "") {
    return { ok: false, code: "REFUND_REASON_REQUIRED", params: {} };
  }

  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: input.patientId }, select: { id: true } });
    if (patient === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "patient" as const } };
    }

    const before = await balanceOf(tx, input.patientId);
    if (input.amountMinor > before.balanceMinor) {
      return {
        ok: false as const,
        code: "INSUFFICIENT_CREDIT" as const,
        params: { limit: before.balanceMinor, actual: input.amountMinor },
      };
    }

    await tx.patientCredit.create({
      data: injected({
        id: randomUUID(),
        patientId: input.patientId,
        movement: "REFUNDED",
        amountMinor: input.amountMinor,
        reason: input.reason.trim(),
        actorUserId: caller.actor.userId,
      }),
    });

    const after = await balanceOf(tx, input.patientId);
    return { ok: true as const, value: { refundedMinor: input.amountMinor, balanceMinor: after.balanceMinor } };
  });
}
