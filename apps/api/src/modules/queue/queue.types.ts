import type { AppointmentStatus } from "../../generated/prisma/client.ts";
import type { QueueOrdering } from "./domain/ordering.ts";

/**
 * The queue's contracts — the shapes callers depend on, kept apart from the code that fulfils them.
 *
 * These are imported by `queue.moves.ts`, `queue.queries.ts` and, from checkpoint 4, the
 * controller and its DTOs. They live here so that adding an endpoint does not mean importing the
 * transaction machinery to get at a type.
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

export interface NoShowCandidate {
  appointmentId: string;
  patientId: string;
  patientName: string | null;
  doctorId: string;
  scheduledStart: Date;
  /** The instant from which a human may mark this absent — Q9's readiness plus grace. */
  eligibleSince: Date;
}

/** Statuses that put a patient on the queue. Terminal ones have left it. */
export const ON_QUEUE: readonly AppointmentStatus[] = [
  "BOOKED",
  "CONFIRMED",
  "ARRIVED",
  "WAITING",
  "IN_CONSULTATION",
];
