import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { graceReferenceInstant, isNoShowCandidate } from "./domain/no-show.ts";
import { orderQueue } from "./domain/ordering.ts";
import { doctorFreeAt } from "./queue.readiness.ts";
import { ON_QUEUE, type NoShowCandidate, type QueueEntry, type QueueQuery } from "./queue.types.ts";

/**
 * The queue's reads. Mutations live in `queue.moves.ts`.
 *
 * Nothing in this file writes, and in `pendingNoShows()`'s case that is a ruling rather than a
 * property of the current implementation — see the note on it.
 */

/**
 * The whole queue screen in one request.
 *
 * One query and one snapshot, for the same reason the week grid is one request rather than seven:
 * several requests are several snapshots, and a queue that disagrees with itself between two of
 * them is a bug that only appears on a busy morning.
 *
 * The day bounds are **passed in**, not computed here with `date_trunc`. Q12: the queue and the
 * day view answer "which day is this appointment on" with the same code, or a patient seen at
 * 00:30 in a Thursday-night clinic vanishes from the screen they are standing in front of.
 */
export async function describeQueue(
  caller: CallerContext,
  query: QueueQuery,
): Promise<{ date: string; entries: QueueEntry[] }> {
  const rows = await withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.appointment.findMany({
      where: {
        scheduledStart: { gte: query.dayStart, lt: query.dayEnd },
        status: { in: [...ON_QUEUE] },
        ...(query.doctorId === undefined ? {} : { doctorId: query.doctorId }),
      },
      select: {
        id: true,
        patientId: true,
        doctorId: true,
        serviceId: true,
        status: true,
        source: true,
        scheduledStart: true,
        scheduledEnd: true,
        arrivedAt: true,
        waitingStartedAt: true,
        consultationStartedAt: true,
        patient: { select: { fullNameAr: true } },
      },
    }),
  );

  const entries: QueueEntry[] = rows.map((r) => ({
    appointmentId: r.id,
    patientId: r.patientId,
    patientName: r.patient?.fullNameAr ?? null,
    doctorId: r.doctorId,
    serviceId: r.serviceId,
    status: r.status,
    scheduledStart: r.scheduledStart,
    scheduledEnd: r.scheduledEnd,
    arrivedAt: r.arrivedAt,
    waitingStartedAt: r.waitingStartedAt,
    consultationStartedAt: r.consultationStartedAt,
    waitedMs: r.arrivedAt === null ? null : query.now.getTime() - r.arrivedAt.getTime(),
    isWalkIn: r.source === "WALK_IN",
  }));

  return { date: query.date, entries: orderQueue(entries, query.ordering) };
}

/**
 * Appointments a person should be **asked** about — `PHASE-3.md` Q8.
 *
 * ## This function writes nothing, and that is the ruling, not an omission
 *
 * It is tempting to automate: the rows are right here, the grace has elapsed, marking them is one
 * `update`. **Do not.** `NO_SHOW` is terminal *and* it releases the slot — `constraintOccupies`
 * treats it as free — so an automatic mark can give away the time of a patient who is sitting in
 * the waiting room, with no transition back.
 *
 * That is not a rare case. The doctor runs ninety minutes late, the patient has been there since
 * ten, and the appointment book says their grace expired an hour ago. Q9's readiness instant makes
 * the list far better but it cannot fix this, because no instant can know that someone is in the
 * room. Only a person looking can.
 *
 * The failure is also invisible in testing, because test data never sits in a waiting room.
 *
 * **To whoever later proposes automating this as an efficiency:** what you are buying is a
 * receptionist clicking a button. What you are risking is telling a patient in front of you that
 * the system has recorded them as absent. Those are not comparable.
 */
export async function pendingNoShows(
  caller: CallerContext,
  query: { dayStart: Date; dayEnd: Date; now: Date },
): Promise<NoShowCandidate[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const tenant = await tx.tenant.findUnique({
      where: { id: caller.tenantId },
      select: { noShowGraceMinutes: true },
    });
    const graceMinutes = tenant?.noShowGraceMinutes ?? 30;

    // Only ever the two statuses MARK_NO_SHOW is legal from: a patient who checked in cannot
    // later be absent, and the state machine says so. Selecting them here as well keeps the list
    // from offering a person a choice the machine would refuse.
    const rows = await tx.appointment.findMany({
      where: {
        scheduledStart: { gte: query.dayStart, lt: query.dayEnd },
        status: { in: ["BOOKED", "CONFIRMED"] },
      },
      select: {
        id: true,
        patientId: true,
        doctorId: true,
        scheduledStart: true,
        patient: { select: { fullNameAr: true } },
      },
      orderBy: { scheduledStart: "asc" },
    });

    const freeAtByDoctor = new Map<string, Date | null>();
    const candidates: NoShowCandidate[] = [];

    for (const r of rows) {
      if (!freeAtByDoctor.has(r.doctorId)) {
        freeAtByDoctor.set(r.doctorId, await doctorFreeAt(tx, r.doctorId, query.now));
      }
      const freeAt = freeAtByDoctor.get(r.doctorId) ?? null;
      const input = {
        scheduledStart: r.scheduledStart,
        doctorFreeAt: freeAt,
        graceMinutes,
        now: query.now,
      };
      if (!isNoShowCandidate(input)) continue;

      candidates.push({
        appointmentId: r.id,
        patientId: r.patientId,
        patientName: r.patient?.fullNameAr ?? null,
        doctorId: r.doctorId,
        scheduledStart: r.scheduledStart,
        eligibleSince: new Date(
          graceReferenceInstant(r.scheduledStart, freeAt).getTime() + graceMinutes * 60_000,
        ),
      });
    }

    return candidates;
  });
}
