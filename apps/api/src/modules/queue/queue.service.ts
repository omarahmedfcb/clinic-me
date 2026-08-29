import type { AppointmentStatus } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { transition, type AppointmentEvent } from "../appointments/domain/transition.ts";
import { graceReferenceInstant, isNoShowCandidate } from "./domain/no-show.ts";
import { orderQueue, type QueueOrdering } from "./domain/ordering.ts";

/**
 * The queue — `PHASE-3.md` §6.
 *
 * **This is the interface, not a controller's helper**, on the same terms as
 * `appointments.service.ts`: no NestJS types, failure is a value, and the caller supplies its
 * identity. The AI tool layer will call these directly.
 *
 * ## Compare-and-set, and the case the state machine cannot see (Q2)
 *
 * Every mutation takes an `expectedStatus`. If the row has moved on, it refuses with
 * `QUEUE_MOVED_ON` rather than applying.
 *
 * This is not belt-and-braces over `transition()`. It closes a hole the state machine
 * *structurally cannot*: `ARRIVED → WAITING` applied twice by two clients is **legal both times**.
 * The machine sees a legal edge on each call and approves both, and without a compare-and-set the
 * second silently overwrites the first `waiting_started_at` — quietly changing the queue's order,
 * with nothing anywhere recording that it did.
 *
 * It is a compare-and-set on one row, not a lock and not a queue-level version. The queue race is
 * two clients editing *different* rows, where both writes should succeed; a version over the whole
 * queue would manufacture conflicts between actions that do not conflict.
 *
 * ## Refusals are written for a receptionist
 *
 * `QUEUE_MOVED_ON` carries the current status and who moved it, so the caller can say "Dr Hisham
 * already started this patient" instead of "ILLEGAL_TRANSITION from IN_CONSULTATION". The second
 * sentence is true and useless.
 *
 * ## What this file deliberately does not do
 *
 * **It never marks anyone absent on its own.** `pendingNoShows()` is a read with no write path —
 * see the note there. Q8 is a ruling, not an implementation detail.
 */

export type QueueRefusalReason =
  | "NOT_FOUND"
  | "QUEUE_MOVED_ON"
  | "ILLEGAL_TRANSITION"
  | "TERMINAL_STATUS"
  | "GRACE_PERIOD_NOT_ELAPSED"
  | "REASON_REQUIRED"
  | "MISSING_CONTEXT";

export interface QueueMoveInput {
  appointmentId: string;
  /** Compare-and-set (Q2). The status the caller's screen was showing. */
  expectedStatus: AppointmentStatus;
  now: Date;
  /** Required for CANCEL; ignored otherwise. */
  reason?: string;
}

export type QueueMoveResult =
  | { ok: true; appointmentId: string; status: AppointmentStatus }
  | {
      ok: false;
      reason: QueueRefusalReason;
      detail: string;
      /** Present on QUEUE_MOVED_ON, so the caller can say what actually happened. */
      currentStatus?: AppointmentStatus;
      movedBy?: string | null;
    };

export interface QueueEntry {
  appointmentId: string;
  patientId: string;
  patientName: string | null;
  doctorId: string;
  serviceId: string;
  status: AppointmentStatus;
  scheduledStart: Date;
  scheduledEnd: Date;
  arrivedAt: Date | null;
  waitingStartedAt: Date | null;
  consultationStartedAt: Date | null;
  /** Milliseconds since arrival, or null if not yet arrived. Computed against the passed `now`. */
  waitedMs: number | null;
  isWalkIn: boolean;
}

/** Statuses that put a patient on the queue. Terminal ones have left it. */
const ON_QUEUE: readonly AppointmentStatus[] = [
  "BOOKED",
  "CONFIRMED",
  "ARRIVED",
  "WAITING",
  "IN_CONSULTATION",
];

/**
 * Reads one appointment and checks the caller's expectation against it.
 *
 * Returns the row so callers do not fetch twice, and a refusal that already carries who moved it.
 */
async function claimRow(
  tx: TransactionClient,
  input: QueueMoveInput,
): Promise<
  | { ok: true; row: { id: string; status: AppointmentStatus; scheduledStart: Date; doctorId: string } }
  | { ok: false; refusal: QueueMoveResult }
> {
  const row = await tx.appointment.findFirst({
    where: { id: input.appointmentId },
    select: { id: true, status: true, scheduledStart: true, doctorId: true },
  });

  // 404, not 403 — a cross-tenant id must be indistinguishable from one that never existed.
  if (row === null) {
    return {
      ok: false,
      refusal: { ok: false, reason: "NOT_FOUND", detail: "No such appointment." },
    };
  }

  if (row.status !== input.expectedStatus) {
    // Who moved it, from the append-only history, so the caller can name them.
    const last = await tx.appointmentEvent.findFirst({
      where: { appointmentId: row.id, eventType: "STATUS_CHANGED" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { actorUserId: true },
    });

    return {
      ok: false,
      refusal: {
        ok: false,
        reason: "QUEUE_MOVED_ON",
        detail:
          `This appointment is ${row.status}, not ${input.expectedStatus}. Someone else moved it ` +
          `while your screen was showing the older state.`,
        currentStatus: row.status,
        movedBy: last?.actorUserId ?? null,
      },
    };
  }

  return { ok: true, row };
}

/** The columns a transition stamps. Kept as data so a new edge cannot forget its timestamp. */
const TIMESTAMP_OF: Partial<Record<AppointmentEvent, "arrivedAt" | "waitingStartedAt" | "consultationStartedAt" | "consultationEndedAt">> = {
  ARRIVE: "arrivedAt",
  MARK_WAITING: "waitingStartedAt",
  START_CONSULTATION: "consultationStartedAt",
  COMPLETE: "consultationEndedAt",
};

/**
 * Applies one event to one row, inside a transaction the caller owns.
 *
 * Writes the status, its timestamp, and the `appointment_events` row together — history is not
 * optional, and a status change without one is a record we cannot explain later.
 */
async function applyEvent(
  tx: TransactionClient,
  caller: CallerContext,
  row: { id: string; status: AppointmentStatus },
  event: AppointmentEvent,
  // Non-optional here even though `transition()` defaults it: every queue event needs at least
  // `now`, and a missing context would silently skip the grace check on MARK_NO_SHOW.
  context: NonNullable<Parameters<typeof transition>[2]> & { now: Date },
): Promise<{ ok: true; status: AppointmentStatus } | { ok: false; refusal: QueueMoveResult }> {
  const decision = transition(row.status, event, context);
  if (!decision.ok) {
    return {
      ok: false,
      refusal: { ok: false, reason: decision.reason, detail: decision.detail },
    };
  }

  const stamp = TIMESTAMP_OF[event];
  await tx.appointment.update({
    where: { id: row.id },
    data: {
      status: decision.next,
      updatedBy: caller.actor.userId,
      ...(stamp === undefined ? {} : { [stamp]: context.now }),
    },
  });

  await tx.appointmentEvent.create({
    data: injected({
      appointmentId: row.id,
      eventType: "STATUS_CHANGED",
      fromStatus: row.status,
      toStatus: decision.next,
      reason: context.reason ?? null,
      actorUserId: caller.actor.userId,
    }),
  });

  return { ok: true, status: decision.next };
}

/**
 * Check a patient in — `ARRIVE` **and** `MARK_WAITING`, one action (Q6).
 *
 * Two buttons for one human event fails a gate measured in ten minutes to competence. The
 * distinction survives in the data: `arrived_at` and `waiting_started_at` are separate columns and
 * both are written, so a clinic that later wants a distinct arrival desk loses nothing.
 *
 * Both events are applied in **one transaction**. A check-in that left a patient `ARRIVED` but not
 * `WAITING` because the second write failed would put them in a state the queue does not render.
 */
export async function checkIn(caller: CallerContext, input: QueueMoveInput): Promise<QueueMoveResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimRow(tx, input);
    if (!claimed.ok) return claimed.refusal;

    const arrived = await applyEvent(tx, caller, claimed.row, "ARRIVE", { now: input.now });
    if (!arrived.ok) return arrived.refusal;

    const waiting = await applyEvent(
      tx,
      caller,
      { id: claimed.row.id, status: arrived.status },
      "MARK_WAITING",
      { now: input.now },
    );
    if (!waiting.ok) return waiting.refusal;

    return { ok: true as const, appointmentId: claimed.row.id, status: waiting.status };
  });
}

/**
 * Move an already-arrived patient into the waiting list.
 *
 * `checkIn()` bundles this with `ARRIVE` (Q6), which is what reception uses and what the endpoint
 * table in §6 exposes. This exists separately because the state machine has the edge and a clinic
 * with a distinct arrival desk would need exactly it — and because bundling two writes is a
 * decision about the *screen*, not a reason for the service to be unable to express one of them.
 *
 * It is not a second button. There is no endpoint for it in Phase 3.
 */
export async function markWaiting(
  caller: CallerContext,
  input: QueueMoveInput,
): Promise<QueueMoveResult> {
  return moveOne(caller, input, "MARK_WAITING");
}

/**
 * Start a consultation.
 *
 * **No exclusivity check (Q7).** A doctor with two consultations open at once is allowed and made
 * visible rather than refused: stepping out of one consultation to do a quick dressing change is
 * ordinary in a real clinic, and refusing it would make a real situation unrepresentable to keep
 * the implementation tidy. The failure this might have caught — reception starting the wrong
 * patient from a stale screen — is Q2's compare-and-set, which is where it belongs, because that
 * is a staleness problem and not a clinical one.
 */
export async function startConsultation(
  caller: CallerContext,
  input: QueueMoveInput,
): Promise<QueueMoveResult> {
  return moveOne(caller, input, "START_CONSULTATION");
}

export async function completeConsultation(
  caller: CallerContext,
  input: QueueMoveInput,
): Promise<QueueMoveResult> {
  return moveOne(caller, input, "COMPLETE");
}

/**
 * Mark a patient absent. **A human action only** — see `pendingNoShows()`.
 *
 * The grace period is enforced inside `transition()`, measured from the readiness instant (Q9):
 * the later of the appointment's start and the moment that doctor last became free.
 */
export async function markNoShow(
  caller: CallerContext,
  input: QueueMoveInput,
): Promise<QueueMoveResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimRow(tx, input);
    if (!claimed.ok) return claimed.refusal;

    const tenant = await tx.tenant.findUnique({
      where: { id: caller.tenantId },
      select: { noShowGraceMinutes: true },
    });

    const applied = await applyEvent(tx, caller, claimed.row, "MARK_NO_SHOW", {
      now: input.now,
      scheduledStart: claimed.row.scheduledStart,
      graceReference: graceReferenceInstant(
        claimed.row.scheduledStart,
        await doctorFreeAt(tx, claimed.row.doctorId, input.now),
      ),
      noShowGraceMinutes: tenant?.noShowGraceMinutes ?? 30,
    });
    if (!applied.ok) return applied.refusal;

    return { ok: true as const, appointmentId: claimed.row.id, status: applied.status };
  });
}

/** One row, one event — the shape every queue move except check-in and no-show shares. */
async function moveOne(
  caller: CallerContext,
  input: QueueMoveInput,
  event: AppointmentEvent,
): Promise<QueueMoveResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimRow(tx, input);
    if (!claimed.ok) return claimed.refusal;

    const applied = await applyEvent(tx, caller, claimed.row, event, {
      now: input.now,
      reason: input.reason ?? null,
    });
    if (!applied.ok) return applied.refusal;

    return { ok: true as const, appointmentId: claimed.row.id, status: applied.status };
  });
}

/** When that doctor last finished with someone. The database half of Q9's readiness instant. */
async function doctorFreeAt(
  tx: TransactionClient,
  doctorId: string,
  now: Date,
): Promise<Date | null> {
  const last = await tx.appointment.findFirst({
    where: {
      doctorId,
      status: "COMPLETED",
      consultationEndedAt: { not: null, lte: now },
    },
    orderBy: { consultationEndedAt: "desc" },
    select: { consultationEndedAt: true },
  });
  return last?.consultationEndedAt ?? null;
}

export interface QueueQuery {
  /** The clinic-local day, `YYYY-MM-DD`. */
  date: string;
  /** Bounds of that day as instants, resolved by the caller in the tenant's zone (Q12). */
  dayStart: Date;
  dayEnd: Date;
  now: Date;
  /** Restricts to one doctor. A doctor viewing their own queue passes their own id. */
  doctorId?: string;
  ordering?: QueueOrdering;
}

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

export interface NoShowCandidate {
  appointmentId: string;
  patientId: string;
  patientName: string | null;
  doctorId: string;
  scheduledStart: Date;
  /** The instant from which a human may mark this absent — Q9's readiness plus grace. */
  eligibleSince: Date;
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
