// The admin review queue — Phase 5 PR 8, ruling 2's other half.
// The doctor prices the line and the invoice proceeds; admin decides afterwards, and is recorded.

import type { RefusalParams } from "../../common/refusals.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";

export type ReviewRefusalReason = "NOT_FOUND" | "ALREADY_DECIDED";

export type ReviewResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ReviewRefusalReason; params: RefusalParams };

export interface ReviewQueueEntry {
  lineId: string;
  chargeId: string;
  visitId: string;
  patientName: string;
  doctorName: string | null;
  nameSnapshot: string;
  unitPriceMinor: number;
  quantity: number;
  recordedAt: string;
}

/**
 * Every line a doctor priced that nobody has decided on yet.
 *
 * Ordered oldest first: a queue a clinic works through from the top, not a list that reshuffles as
 * new consultations finish.
 */
export async function listReviewQueue(caller: {
  tenantId: string;
  actor: ActorContext;
}): Promise<ReviewQueueEntry[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const lines = await tx.visitChargeLine.findMany({
      where: { needsReview: true },
      select: {
        id: true,
        chargeId: true,
        nameSnapshot: true,
        unitPriceMinor: true,
        quantity: true,
        createdAt: true,
        charge: {
          select: {
            visitId: true,
            patient: { select: { fullNameAr: true } },
            visit: {
              select: {
                doctor: { select: { title: true, membership: { select: { user: { select: { fullName: true } } } } } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return lines.map((line) => ({
      lineId: line.id,
      chargeId: line.chargeId,
      visitId: line.charge.visitId,
      patientName: line.charge.patient.fullNameAr,
      doctorName:
        line.charge.visit.doctor === null
          ? null
          : `${line.charge.visit.doctor.title} ${line.charge.visit.doctor.membership.user.fullName}`.trim(),
      nameSnapshot: line.nameSnapshot,
      unitPriceMinor: line.unitPriceMinor,
      quantity: line.quantity,
      recordedAt: line.createdAt.toISOString(),
    }));
  });
}

/**
 * Clears a line, optionally correcting its price first.
 *
 * **A line leaves the queue only when a decision is recorded against it**, never by being edited
 * out: `reviewed_by_user_id` and `reviewed_at` are written together, and a corrected line keeps the
 * figure the doctor entered in `price_before_review_minor`. Medical and financial records are never
 * overwritten without trace (`CLAUDE.md`), and "what did the doctor actually say" is the question a
 * corrected invoice raises.
 *
 * The charge's subtotal moves with the line, because the subtotal is what the patient is asked to
 * pay and a corrected line that left it alone would be a correction nobody is charged.
 */
export async function reviewChargeLine(
  caller: { tenantId: string; actor: ActorContext },
  lineId: string,
  input: { correctedPriceMinor?: number | null },
  now: Date,
): Promise<ReviewResult<{ lineId: string; unitPriceMinor: number; subtotalMinor: number }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const line = await tx.visitChargeLine.findFirst({
      where: { id: lineId },
      select: {
        id: true,
        chargeId: true,
        needsReview: true,
        unitPriceMinor: true,
        quantity: true,
      },
    });
    if (line === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "procedure" as const } };
    }
    if (!line.needsReview) {
      // Not an error worth hiding: the screen that sent this was looking at a queue somebody else
      // has already worked through.
      return { ok: false as const, code: "ALREADY_DECIDED" as const, params: {} };
    }

    const corrected = input.correctedPriceMinor ?? null;
    const newPrice = corrected ?? line.unitPriceMinor;

    await tx.visitChargeLine.update({
      where: { id: lineId },
      data: {
        needsReview: false,
        reviewedByUserId: caller.actor.userId,
        reviewedAt: now,
        ...(corrected === null
          ? {}
          : { unitPriceMinor: corrected, priceBeforeReviewMinor: line.unitPriceMinor }),
      },
    });

    // Recomputed from the lines rather than adjusted by a delta: a delta is a second place the
    // arithmetic can be wrong, and the lines are the only record of what the charge is made of.
    const lines = await tx.visitChargeLine.findMany({
      where: { chargeId: line.chargeId },
      select: { unitPriceMinor: true, quantity: true },
    });
    const subtotal = lines.reduce((total, row) => total + row.unitPriceMinor * row.quantity, 0);
    await tx.visitCharge.update({
      where: { id: line.chargeId },
      data: { subtotalMinor: subtotal },
    });

    return {
      ok: true as const,
      value: { lineId, unitPriceMinor: newPrice, subtotalMinor: subtotal },
    };
  });
}
