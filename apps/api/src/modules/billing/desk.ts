// The desk — Phase 5 PR 9. What a visit costs, what has been paid, and the receipt for each payment.

import { randomUUID } from "node:crypto";
import type { PaymentMethod } from "../../generated/prisma/enums.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";

export type DeskRefusalReason =
  | "NOT_FOUND"
  | "DISCOUNT_ABOVE_CEILING"
  | "SPLIT_EXCEEDS_CHARGE"
  | "ALREADY_SETTLED";

export type DeskResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: DeskRefusalReason; params: RefusalParams };

export interface ChargeLineView {
  id: string;
  nameSnapshot: string;
  unitPriceMinor: number;
  quantity: number;
  source: string;
  needsReview: boolean;
}

export interface ReceiptView {
  paymentId: string;
  receiptNumber: number;
  receiptDate: string;
  amountMinor: number;
  method: string;
  collectedBy: string | null;
}

export interface DeskCharge {
  chargeId: string;
  visitId: string;
  patientId: string;
  patientName: string;
  status: string;
  subtotalMinor: number;
  discountMinor: number;
  discountReason: string | null;
  payerShareMinor: number;
  patientShareMinor: number;
  paidMinor: number;
  balanceMinor: number;
  /** The lower of whichever ceilings this charge was written under. Null means no ceiling applied. */
  discountCeilingMinor: number | null;
  lines: ChargeLineView[];
  receipts: ReceiptView[];
}

const CEILING = (subtotal: number, percent: number | null, minor: number | null): number | null => {
  const fromPercent = percent === null ? null : Math.floor((subtotal * percent) / 100);
  const candidates = [fromPercent, minor].filter((value): value is number => value !== null);
  // `LEAST` ignoring nulls, in TypeScript: a clinic that sets only one half is bound by that one.
  return candidates.length === 0 ? null : Math.min(...candidates);
};

export async function getDeskCharge(
  caller: { tenantId: string; actor: ActorContext },
  chargeId: string,
): Promise<DeskResult<DeskCharge>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => readCharge(tx, chargeId));
}

/**
 * The read itself, taking the transaction.
 *
 * Separated from `getDeskCharge` so a caller that has *just written* can re-read inside the same
 * transaction. Opening a second one would not see the uncommitted write, and the desk would render
 * the figure it had before the discount it just applied -- which looks exactly like a failed save.
 */
async function readCharge(
  tx: Parameters<Parameters<typeof withTenant>[2]>[0],
  chargeId: string,
): Promise<DeskResult<DeskCharge>> {
  {
    const charge = await tx.visitCharge.findFirst({
      where: { id: chargeId },
      select: {
        id: true,
        visitId: true,
        patientId: true,
        status: true,
        subtotalMinor: true,
        discountMinor: true,
        discountReason: true,
        payerShareMinor: true,
        ceilingPercentSnapshot: true,
        ceilingMinorSnapshot: true,
        patient: { select: { fullNameAr: true } },
        lines: {
          select: {
            id: true,
            nameSnapshot: true,
            unitPriceMinor: true,
            quantity: true,
            source: true,
            needsReview: true,
          },
          orderBy: { createdAt: "asc" },
        },
        payments: {
          select: {
            id: true,
            receiptNumber: true,
            receiptDate: true,
            amountMinor: true,
            method: true,
            collectedByUser: { select: { fullName: true } },
          },
          orderBy: { receiptNumber: "asc" },
        },
      },
    });
    if (charge === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "visit" as const } };
    }

    // The money that is *derived* comes from the view, never from arithmetic here (D7 as amended).
    const balances = await tx.$queryRaw<
      { patient_share_minor: number; paid_minor: number; balance_minor: number }[]
    >`SELECT patient_share_minor, paid_minor, balance_minor
        FROM visit_charge_balances WHERE charge_id = ${chargeId}::uuid`;
    const balance = balances[0];

    return {
      ok: true as const,
      value: {
        chargeId: charge.id,
        visitId: charge.visitId,
        patientId: charge.patientId,
        patientName: charge.patient.fullNameAr,
        status: charge.status,
        subtotalMinor: charge.subtotalMinor,
        discountMinor: charge.discountMinor,
        discountReason: charge.discountReason,
        payerShareMinor: charge.payerShareMinor,
        patientShareMinor: balance?.patient_share_minor ?? 0,
        paidMinor: balance?.paid_minor ?? 0,
        balanceMinor: balance?.balance_minor ?? 0,
        discountCeilingMinor: CEILING(
          charge.subtotalMinor,
          charge.ceilingPercentSnapshot,
          charge.ceilingMinorSnapshot,
        ),
        lines: charge.lines,
        receipts: charge.payments.map((payment) => ({
          paymentId: payment.id,
          receiptNumber: payment.receiptNumber,
          receiptDate: payment.receiptDate.toISOString().slice(0, 10),
          amountMinor: payment.amountMinor,
          method: payment.method,
          collectedBy: payment.collectedByUser?.fullName ?? null,
        })),
      },
    };
  }
}

/**
 * Applies a discount.
 *
 * **Above the ceiling needs an authoriser, and only owner or admin may be one** (ruling 4). The
 * database refuses an unauthorised discount above the ceiling regardless; this decides whether the
 * caller is entitled to be the authoriser, which is a question about the person rather than about
 * the row and therefore cannot live in a `CHECK`.
 */
export async function applyDiscount(
  caller: { tenantId: string; actor: ActorContext; role: string },
  chargeId: string,
  input: { discountMinor: number; reason: string },
): Promise<DeskResult<DeskCharge>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const charge = await tx.visitCharge.findFirst({
      where: { id: chargeId },
      select: {
        id: true,
        subtotalMinor: true,
        status: true,
        ceilingPercentSnapshot: true,
        ceilingMinorSnapshot: true,
      },
    });
    if (charge === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "visit" as const } };
    }
    if (charge.status === "VOID") {
      return { ok: false as const, code: "ALREADY_SETTLED" as const, params: {} };
    }

    const ceiling = CEILING(
      charge.subtotalMinor,
      charge.ceilingPercentSnapshot,
      charge.ceilingMinorSnapshot,
    );
    const aboveCeiling = ceiling !== null && input.discountMinor > ceiling;
    const mayExceed = caller.role === "OWNER" || caller.role === "ADMIN";

    if (aboveCeiling && !mayExceed) {
      return {
        ok: false as const,
        code: "DISCOUNT_ABOVE_CEILING" as const,
        params: { limit: ceiling, actual: input.discountMinor },
      };
    }

    await tx.visitCharge.update({
      where: { id: chargeId },
      data: {
        discountMinor: input.discountMinor,
        discountReason: input.discountMinor === 0 ? null : input.reason,
        // Named rather than flagged: "who allowed this" is what anyone looking at the invoice asks.
        discountAuthorisedByUserId: aboveCeiling ? caller.actor.userId : null,
      },
    });

    // Re-read inside this transaction, so the desk sees what it just wrote.
    return readCharge(tx, chargeId);
  });
}

/** Records money handed over. Several per charge: two part-payments in cash then Instapay is ordinary. */
export async function recordPayment(
  caller: { tenantId: string; actor: ActorContext },
  input: {
    chargeId: string | null;
    patientId: string;
    appointmentId: string | null;
    amountMinor: number;
    method: PaymentMethod;
  },
  now: Date,
): Promise<DeskResult<ReceiptView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    let visitId: string | null = null;
    if (input.chargeId !== null) {
      const charge = await tx.visitCharge.findFirst({
        where: { id: input.chargeId },
        select: { visitId: true },
      });
      if (charge === null) {
        return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "visit" as const } };
      }
      visitId = charge.visitId;
    }

    const payment = await tx.payment.create({
      data: injected({
        id: randomUUID(),
        patientId: input.patientId,
        appointmentId: input.appointmentId,
        visitId,
        chargeId: input.chargeId,
        amountMinor: input.amountMinor,
        method: input.method,
        // A receipt is written when money is taken, so it is paid by definition. Whether it settles
        // the whole charge is the balance's business, not this row's.
        status: "PAID",
        collectedByUserId: caller.actor.userId,
        paidAt: now,
      }),
      select: { id: true, receiptNumber: true, receiptDate: true, amountMinor: true, method: true },
    });

    // Read back separately: `create` with a relation in its select is not available on this model,
    // and the collector is the caller, so it is a lookup rather than a join.
    const collector = await tx.user.findFirst({
      where: { id: caller.actor.userId },
      select: { fullName: true },
    });

    return {
      ok: true as const,
      value: {
        paymentId: payment.id,
        receiptNumber: payment.receiptNumber,
        receiptDate: payment.receiptDate.toISOString().slice(0, 10),
        amountMinor: payment.amountMinor,
        method: payment.method,
        collectedBy: collector?.fullName ?? null,
      },
    };
  });
}


