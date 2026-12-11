// "Your turn is near": who, among the patients waiting at a clinic, is next enough to be told. Pure -- no database, no clock of its own,
// the same discipline as reminder-plan.ts -- so the rule is one function a test can read and the sweeper only fetches and writes.
//
// A patient is told when at most TURN_NEAR_MAX_AHEAD patients wait ahead of them for the same doctor, in the order the queue itself
// uses (orderQueue: arrival order). The sweep runs every minute and a patient is told once (the intent's dedupe key), so a queue that
// jumps by two in one minute still tells whoever crossed the line, and a queue that reshuffles tells nobody twice.
//
// A patient who has only just checked in is not told. They are standing at the desk, and "your turn is near" a minute after arriving
// is noise; TURN_NEAR_MIN_WAIT_MS is how long someone must have been waiting before the message is useful.

import { orderQueue } from "../queue/domain/ordering.ts";

const MINUTE_MS = 60_000;

/** Patients waiting ahead of someone, at most, for them to be told. */
export const TURN_NEAR_MAX_AHEAD = 2;
/** How long someone must have waited before they are told, so a patient who arrives to a short queue is not messaged at the desk. */
export const TURN_NEAR_MIN_WAIT_MS = 5 * MINUTE_MS;
/** After this the notice is no use: the patient has been called, or the queue has moved on. */
export const TURN_NEAR_TTL_MS = 30 * MINUTE_MS;

export interface WaitingPatient {
  appointmentId: string;
  doctorId: string;
  scheduledStart: Date;
  arrivedAt: Date | null;
  waitingStartedAt: Date | null;
}

/** The appointments whose patient should be told now. `waiting` holds only patients in the WAITING status, of every doctor. */
export function turnNearCandidates(waiting: readonly WaitingPatient[], now: Date): string[] {
  const byDoctor = new Map<string, WaitingPatient[]>();
  for (const row of waiting) {
    // No arrival instant, no place in an arrival-ordered queue.
    if (row.arrivedAt === null) continue;
    const queue = byDoctor.get(row.doctorId);
    if (queue === undefined) byDoctor.set(row.doctorId, [row]);
    else queue.push(row);
  }

  const told: string[] = [];
  for (const queue of byDoctor.values()) {
    orderQueue(queue).forEach((row, ahead) => {
      if (ahead > TURN_NEAR_MAX_AHEAD) return;
      const since = row.waitingStartedAt ?? row.arrivedAt;
      if (since === null || now.getTime() - since.getTime() < TURN_NEAR_MIN_WAIT_MS) return;
      told.push(row.appointmentId);
    });
  }
  return told;
}
