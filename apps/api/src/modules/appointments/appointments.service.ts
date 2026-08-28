import type { AppointmentSource, AppointmentStatus } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext, type TransactionClient } from "../../prisma/with-tenant.ts";
import { describeDay, type DayDescription } from "./domain/describe-day.ts";
import { generateSlots } from "./domain/generate-slots.ts";
import { transition, type AppointmentEvent } from "./domain/transition.ts";
import type { DayPlanInput, Slot } from "./domain/types.ts";
import { mintSlotToken, verifySlotToken } from "./slot-token.ts";

/**
 * Appointments: availability, booking, rescheduling, cancellation.
 *
 * **This is the interface, not a controller's helper.** ARCHITECTURE.md §12: the AI tool layer
 * "never touches the database — it calls the same service layer the HTTP controllers use", and
 * `find_available_slots()` and `create_appointment()` are named tools in that registry. The same
 * constraints as `patients.service.ts` therefore apply, for the same reasons:
 *
 * - **No NestJS HTTP types.** A `ConflictException` reaching the WhatsApp agent would be an HTTP
 *   concept arriving somewhere with no HTTP in it.
 * - **Failure is a value.** Every function returns a discriminated result. The controller maps it
 *   to a status code; the agent maps it to a sentence. Two callers, one answer.
 * - **The caller supplies its identity.** `CallerContext` is passed in, never read from
 *   request-scoped storage, because the agent has no request.
 *
 * ## Losing the race is expected behaviour, not an error path
 *
 * The engine offers a slot; `no_double_booking` is the truth. Between the two there is a real gap
 * in which someone else can book, and a `23P01` thirty seconds after a slot was offered is the
 * system working as designed. `bookAppointment` therefore treats it as an ordinary outcome —
 * `SLOT_TAKEN` — not as an exception to be logged and 500'd. Application-level "is it still
 * free?" checks are exactly what the constraint exists to replace: they race, and under
 * concurrency they lose silently.
 */

export interface CallerContext {
  tenantId: string;
  actor: ActorContext;
}

/** Which lead time applies. PHASE-2.md Q22: a human in the clinic, or a remote channel. */
export type BookingChannel = "STAFF" | "PATIENT";

const CHANNEL_OF: Record<AppointmentSource, BookingChannel> = {
  RECEPTION: "STAFF",
  DOCTOR: "STAFF",
  WALK_IN: "STAFF",
  WHATSAPP: "PATIENT",
  ONLINE: "PATIENT",
};

export interface AvailabilityQuery {
  doctorId: string;
  serviceId: string;
  date: string;
  channel: BookingChannel;
  now: Date;
}

export interface OfferedSlot {
  start: Date;
  end: Date;
  utcOffsetMinutes: number;
  /** Opaque. Booking uses the token's values, never the request's (Q24). */
  token: string;
}

export type AvailabilityResult =
  | { ok: true; slots: OfferedSlot[] }
  | { ok: false; reason: "UNKNOWN_DOCTOR" | "UNKNOWN_SERVICE" | "OUTSIDE_HORIZON"; detail: string };

export type BookingResult =
  | { ok: true; appointmentId: string; start: Date; end: Date }
  | {
      ok: false;
      reason: "INVALID_TOKEN" | "EXPIRED_TOKEN" | "SLOT_TAKEN" | "UNKNOWN_PATIENT";
      detail: string;
    };

export type StatusChangeResult =
  | { ok: true; status: AppointmentStatus }
  | { ok: false; reason: "NOT_FOUND" | "ILLEGAL" ; detail: string };

/** Postgres exclusion-constraint violation. The whole point of the design, not a failure. */
const EXCLUSION_VIOLATION = "23P01";
const DOUBLE_BOOKING_CONSTRAINT = "no_double_booking";

/**
 * Did this error come from `no_double_booking` refusing an overlap?
 *
 * **The shape below was measured, not assumed.** My first version checked `error.code === "23P01"`
 * and `error.meta.code`, which is what the Prisma docs suggest and what neither of them is here.
 * Prisma 7 with the `pg` adapter raises a `PrismaClientKnownRequestError` whose own `code` is
 * `P2039` and buries the Postgres code two levels down:
 *
 * ```
 * { code: "P2039",
 *   meta: { modelName: "Appointment",
 *           driverAdapterError: { cause: { code: "23P01", message: "conflicting key value
 *                                          violates exclusion constraint \"no_double_booking\"" } } } }
 * ```
 *
 * That mistake failed loudly — the concurrency test threw instead of returning `SLOT_TAKEN` — but
 * it is worth noting that it would have failed *silently in production*: every loser of a race
 * would have become a 500 while the suite was green, because nothing but a concurrency test ever
 * reaches this branch.
 *
 * **The constraint name is checked too, not just the SQLSTATE.** `23P01` means "some exclusion
 * constraint refused this row". Today there is exactly one on `appointments`, but a future one —
 * a room or an equipment booking, say — would also raise `23P01`, and reporting that to a patient
 * as "that time was just taken" would be a confident lie. Anything else is rethrown.
 */
function isDoubleBookingViolation(error: unknown): boolean {
  const cause = (
    error as { meta?: { driverAdapterError?: { cause?: { code?: unknown; message?: unknown } } } } | null
  )?.meta?.driverAdapterError?.cause;

  if (cause?.code !== EXCLUSION_VIOLATION) return false;
  return String(cause.message ?? "").includes(DOUBLE_BOOKING_CONSTRAINT);
}

/**
 * The scheduling policy a tenant has set, plus the doctor's and service's rows.
 *
 * Fetched together because every availability question needs all of it, and because the
 * granularity must come from the tenant row rather than from the caller (Q18) — a caller-chosen
 * granularity of 1 turns this endpoint into an oracle enumerating a doctor's day minute by minute.
 */
async function loadContext(
  tx: TransactionClient,
  tenantId: string,
  doctorId: string,
  serviceId: string,
): Promise<
  | { ok: true; tenant: SchedulingPolicy; timezone: string; durationMinutes: number; bufferMinutes: number }
  | { ok: false; reason: "UNKNOWN_DOCTOR" | "UNKNOWN_SERVICE" }
> {
  // isActive filtering happens here, not in the engine (Q28): the engine documents that it assumes
  // active inputs, and one place deciding it means two callers cannot decide differently.
  const doctor = await tx.doctor.findFirst({ where: { id: doctorId, isActive: true } });
  if (doctor === null) return { ok: false, reason: "UNKNOWN_DOCTOR" };

  const service = await tx.service.findFirst({ where: { id: serviceId, isActive: true } });
  if (service === null) return { ok: false, reason: "UNKNOWN_SERVICE" };

  // findUnique BY ID, never findMany. `tenants` is the one table here that neither layer of
  // tenant isolation touches: the scoping extension classifies Tenant as "none" (it has no
  // tenant_id column -- it *is* the tenant), and it carries no RLS policy, so an unfiltered read
  // returns every clinic in the database. The only thing scoping this row is the `id` below, and
  // that id comes from the validated JWT (CLAUDE.md) and from nowhere else.
  //
  // This was found the honest way: a `findMany` here returned 173 rows in the test database.
  // Taking `[0]` would have silently applied a stranger's slot granularity, lead times and
  // no-show grace period to this clinic -- a cross-tenant read that no test would have noticed,
  // because the numbers would still have looked like numbers.
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: {
      timezone: true,
      slotGranularityMinutes: true,
      bookingLeadMinutesStaff: true,
      bookingLeadMinutesPatient: true,
      bookingHorizonDays: true,
    },
  });
  if (tenant === null) {
    throw new Error(
      `No tenant row for ${tenantId}. The id came from a validated JWT, so this means the tenant ` +
        "was deleted mid-session rather than that a caller supplied a bad value.",
    );
  }

  return {
    ok: true,
    tenant,
    timezone: tenant.timezone,
    durationMinutes: service.durationMinutes,
    bufferMinutes: service.bufferMinutes,
  };
}

interface SchedulingPolicy {
  slotGranularityMinutes: number;
  bookingLeadMinutesStaff: number;
  bookingLeadMinutesPatient: number;
  bookingHorizonDays: number;
}

/** `YYYY-MM-DD` plus days, as `YYYY-MM-DD`. Calendar arithmetic, no zone involved. */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Fetch the schedule rows the engine needs for one day.
 *
 * Templates and exceptions are for `date` alone — under Q8b a session belongs to the day it began
 * on, so there is nothing the previous day's templates could contribute.
 *
 * **Appointments are different** (Q17). One booked in last night's post-midnight tail occupies
 * real time falling on today, so occupancy is fetched by range overlap across the surrounding
 * days rather than by `scheduled_start` landing on `date`. The range is deliberately generous:
 * it costs one index scan and the alternative is a class of bug that only appears on night
 * clinics.
 */
async function loadDayInput(
  tx: TransactionClient,
  doctorId: string,
  date: string,
  timezone: string,
): Promise<DayPlanInput> {
  const [templates, exceptions] = await Promise.all([
    tx.scheduleTemplate.findMany({ where: { doctorId } }),
    tx.scheduleException.findMany({
      where: {
        date: { gte: new Date(`${addDays(date, -1)}T00:00:00Z`), lte: new Date(`${addDays(date, 1)}T00:00:00Z`) },
        OR: [{ doctorId }, { doctorId: null }],
      },
    }),
  ]);

  const breaks = await tx.scheduleBreak.findMany({
    where: { scheduleTemplateId: { in: templates.map((t) => t.id) } },
  });

  const appointments = await tx.appointment.findMany({
    where: {
      doctorId,
      scheduledStart: { lt: new Date(`${addDays(date, 2)}T00:00:00Z`) },
      scheduledEnd: { gt: new Date(`${addDays(date, -1)}T00:00:00Z`) },
    },
    include: { service: { select: { bufferMinutes: true } } },
  });

  const wall = (time: Date): string => time.toISOString().slice(11, 16);
  const day = (value: Date): string => value.toISOString().slice(0, 10);

  return {
    timezone,
    date,
    doctorId,
    templates: templates.map((t) => ({
      id: t.id,
      doctorId: t.doctorId,
      weekday: t.weekday,
      startTime: wall(t.startTime),
      endTime: wall(t.endTime),
      validFrom: day(t.validFrom),
      validTo: t.validTo === null ? null : day(t.validTo),
    })),
    breaks: breaks.map((b) => ({
      id: b.id,
      scheduleTemplateId: b.scheduleTemplateId,
      startTime: wall(b.startTime),
      endTime: wall(b.endTime),
    })),
    exceptions: exceptions.map((e) => ({
      id: e.id,
      doctorId: e.doctorId,
      date: day(e.date),
      type: e.type,
      startTime: e.startTime === null ? null : wall(e.startTime),
      endTime: e.endTime === null ? null : wall(e.endTime),
    })),
    existingAppointments: appointments.map((a) => ({
      id: a.id,
      doctorId: a.doctorId,
      scheduledStart: a.scheduledStart,
      scheduledEnd: a.scheduledEnd,
      status: a.status,
      allowOverlap: a.allowOverlap,
      serviceBufferMinutes: a.service.bufferMinutes,
    })),
  };
}

/**
 * `find_available_slots()` — ARCHITECTURE.md §12's single source of availability.
 *
 * Returns tokens, not bare times, so that `bookAppointment` can refuse a slot that was never
 * offered. The horizon is enforced here rather than in the engine, which stays date-agnostic and
 * pure; exceeding it is a distinguishable result rather than an empty list, because "we don't
 * book that far ahead" is something the agent has to be able to say.
 */
export async function findAvailableSlots(
  caller: CallerContext,
  query: AvailabilityQuery,
): Promise<AvailabilityResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const context = await loadContext(tx, caller.tenantId, query.doctorId, query.serviceId);
    if (!context.ok) {
      return {
        ok: false as const,
        reason: context.reason,
        detail:
          context.reason === "UNKNOWN_DOCTOR"
            ? "No active doctor with that id in this clinic."
            : "No active service with that id in this clinic.",
      };
    }

    const horizonEnd = addDays(query.now.toISOString().slice(0, 10), context.tenant.bookingHorizonDays);
    if (query.date > horizonEnd) {
      return {
        ok: false as const,
        reason: "OUTSIDE_HORIZON" as const,
        detail: `This clinic books up to ${context.tenant.bookingHorizonDays} days ahead (to ${horizonEnd}).`,
      };
    }

    const dayInput = await loadDayInput(tx, query.doctorId, query.date, context.timezone);
    const leadMinutes =
      query.channel === "STAFF"
        ? context.tenant.bookingLeadMinutesStaff
        : context.tenant.bookingLeadMinutesPatient;

    const slots: Slot[] = generateSlots({
      ...dayInput,
      service: { durationMinutes: context.durationMinutes, bufferMinutes: context.bufferMinutes },
      granularityMinutes: context.tenant.slotGranularityMinutes,
      leadMinutes,
      now: query.now,
    });

    return {
      ok: true as const,
      slots: slots.map((slot) => ({
        start: slot.start,
        end: slot.end,
        utcOffsetMinutes: slot.utcOffsetMinutes,
        token: mintSlotToken(
          {
            tenantId: caller.tenantId,
            doctorId: slot.doctorId,
            serviceId: query.serviceId,
            startMs: slot.start.getTime(),
            endMs: slot.end.getTime(),
          },
          query.now,
        ),
      })),
    };
  });
}

/** The reception day view. Same computation as availability — see `describeDay`. */
export async function describeDoctorDay(
  caller: CallerContext,
  doctorId: string,
  date: string,
): Promise<DayDescription | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctor = await tx.doctor.findFirst({ where: { id: doctorId, isActive: true } });
    if (doctor === null) return null;

    // By id, for the reason spelled out in loadContext: nothing else scopes this table.
    const tenant = await tx.tenant.findUnique({
      where: { id: caller.tenantId },
      select: { timezone: true },
    });
    if (tenant === null) return null;
    const timezone = tenant.timezone;

    return describeDay(await loadDayInput(tx, doctorId, date, timezone));
  });
}

export interface BookingInput {
  slotToken: string;
  patientId: string;
  source: AppointmentSource;
  complaintSummary?: string | null;
  bookingNotes?: string | null;
  now: Date;
}

/**
 * `create_appointment()`.
 *
 * The slot's identity comes **entirely from the token**. Nothing in `BookingInput` names a time,
 * a doctor or a service, so there is no request field for a caller — human or model — to
 * disagree with the offer in.
 */
export async function bookAppointment(
  caller: CallerContext,
  input: BookingInput,
): Promise<BookingResult> {
  const verified = verifySlotToken(input.slotToken, caller.tenantId, input.now);
  if (!verified.ok) {
    const expired = verified.failure === "EXPIRED";
    return {
      ok: false,
      reason: expired ? "EXPIRED_TOKEN" : "INVALID_TOKEN",
      detail: expired
        ? "That slot list has expired. Ask for availability again."
        : "That slot was not offered by this clinic.",
    };
  }
  const { claims } = verified;

  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      const patient = await tx.patient.findFirst({ where: { id: input.patientId } });
      if (patient === null) {
        return {
          ok: false as const,
          reason: "UNKNOWN_PATIENT" as const,
          detail: "No patient with that id in this clinic.",
        };
      }

      const created = await tx.appointment.create({
        data: injected({
          patientId: input.patientId,
          doctorId: claims.doctorId,
          serviceId: claims.serviceId,
          scheduledStart: new Date(claims.startMs),
          scheduledEnd: new Date(claims.endMs),
          status: "BOOKED",
          source: input.source,
          complaintSummary: input.complaintSummary ?? null,
          bookingNotes: input.bookingNotes ?? null,
          createdBy: caller.actor.userId,
          updatedBy: caller.actor.userId,
        }),
      });

      await tx.appointmentEvent.create({
        data: injected({
          appointmentId: created.id,
          eventType: "CREATED",
          fromStatus: null,
          toStatus: "BOOKED",
          toScheduledStart: created.scheduledStart,
          actorUserId: caller.actor.userId,
        }),
      });

      return {
        ok: true as const,
        appointmentId: created.id,
        start: created.scheduledStart,
        end: created.scheduledEnd,
      };
    });
  } catch (error) {
    // Expected, not exceptional. Someone booked this slot between the offer and the insert; the
    // constraint is the arbiter and it said no. There is deliberately no pre-check above — an
    // application-level "is it free?" races, and losing that race silently is the bug the
    // exclusion constraint exists to prevent.
    if (isDoubleBookingViolation(error)) {
      return {
        ok: false,
        reason: "SLOT_TAKEN",
        detail: "That time was taken while you were booking. Ask for availability again.",
      };
    }
    throw error;
  }
}

/**
 * Move an appointment to a different slot.
 *
 * §9: **reschedule is not a status.** It mutates the times, increments `reschedule_count`, and
 * appends an `appointment_events` row carrying both the old and the new start — so the history is
 * never lost and the state machine never gains an edge it does not have.
 *
 * It takes a slot token for the same reason booking does, and it can lose the same race: moving
 * into a slot someone else has just taken is a `SLOT_TAKEN`, not a failure.
 */
export async function rescheduleAppointment(
  caller: CallerContext,
  appointmentId: string,
  slotToken: string,
  now: Date,
): Promise<BookingResult | { ok: false; reason: "NOT_FOUND"; detail: string }> {
  const verified = verifySlotToken(slotToken, caller.tenantId, now);
  if (!verified.ok) {
    const expired = verified.failure === "EXPIRED";
    return {
      ok: false,
      reason: expired ? "EXPIRED_TOKEN" : "INVALID_TOKEN",
      detail: expired
        ? "That slot list has expired. Ask for availability again."
        : "That slot was not offered by this clinic.",
    };
  }
  const { claims } = verified;

  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      const existing = await tx.appointment.findFirst({ where: { id: appointmentId } });
      if (existing === null) {
        return { ok: false as const, reason: "NOT_FOUND" as const, detail: "No such appointment." };
      }

      const updated = await tx.appointment.update({
        where: { id: appointmentId },
        data: {
          scheduledStart: new Date(claims.startMs),
          scheduledEnd: new Date(claims.endMs),
          doctorId: claims.doctorId,
          serviceId: claims.serviceId,
          rescheduleCount: { increment: 1 },
          updatedBy: caller.actor.userId,
        },
      });

      await tx.appointmentEvent.create({
        data: injected({
          appointmentId,
          eventType: "RESCHEDULED",
          fromStatus: existing.status,
          toStatus: existing.status,
          fromScheduledStart: existing.scheduledStart,
          toScheduledStart: updated.scheduledStart,
          actorUserId: caller.actor.userId,
        }),
      });

      return {
        ok: true as const,
        appointmentId,
        start: updated.scheduledStart,
        end: updated.scheduledEnd,
      };
    });
  } catch (error) {
    if (isDoubleBookingViolation(error)) {
      return {
        ok: false,
        reason: "SLOT_TAKEN",
        detail: "That time was taken while you were rescheduling. Ask for availability again.",
      };
    }
    throw error;
  }
}

/**
 * Drive one appointment through the §9 state machine.
 *
 * The decision is `transition()`'s; this function only persists what it returns and appends the
 * `appointment_events` row. A cross-tenant id resolves to `null` and becomes `NOT_FOUND`, never a
 * 403 — the 404 convention, which holds here for the same reason it does in patients: by the time
 * this runs, RLS and the scoping extension have made another clinic's appointment
 * indistinguishable from one that never existed.
 */
export async function changeAppointmentStatus(
  caller: CallerContext,
  appointmentId: string,
  event: AppointmentEvent,
  options: { reason?: string | null; now: Date },
): Promise<StatusChangeResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const appointment = await tx.appointment.findFirst({ where: { id: appointmentId } });
    if (appointment === null) {
      return { ok: false as const, reason: "NOT_FOUND" as const, detail: "No such appointment." };
    }

    const tenant = await tx.tenant.findUnique({
      where: { id: caller.tenantId },
      select: { noShowGraceMinutes: true },
    });
    const decision = transition(appointment.status, event, {
      reason: options.reason,
      now: options.now,
      scheduledStart: appointment.scheduledStart,
      noShowGraceMinutes: tenant?.noShowGraceMinutes,
    });

    if (!decision.ok) {
      return { ok: false as const, reason: "ILLEGAL" as const, detail: decision.detail };
    }

    await tx.appointment.update({
      where: { id: appointmentId },
      data: {
        status: decision.next,
        updatedBy: caller.actor.userId,
        cancellationReason: event === "CANCEL" ? (options.reason ?? null) : appointment.cancellationReason,
      },
    });

    await tx.appointmentEvent.create({
      data: injected({
        appointmentId,
        eventType: event === "CANCEL" ? "CANCELLED" : "STATUS_CHANGED",
        fromStatus: appointment.status,
        toStatus: decision.next,
        reason: options.reason ?? null,
        actorUserId: caller.actor.userId,
      }),
    });

    return { ok: true as const, status: decision.next };
  });
}
