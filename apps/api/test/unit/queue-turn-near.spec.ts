// "Your turn is near": who among the waiting patients is told, decided by one pure function the sweeper only feeds.
import {
  TURN_NEAR_MAX_AHEAD,
  TURN_NEAR_MIN_WAIT_MS,
  turnNearCandidates,
  type WaitingPatient,
} from "../../src/modules/whatsapp/queue-turn-near.ts";

const MINUTE_MS = 60_000;
const NOW = new Date("2026-12-10T10:00:00.000Z");
const minutesAgo = (minutes: number): Date => new Date(NOW.getTime() - minutes * MINUTE_MS);

function patient(id: string, doctorId: string, arrivedMinutesAgo: number | null): WaitingPatient {
  const arrivedAt = arrivedMinutesAgo === null ? null : minutesAgo(arrivedMinutesAgo);
  return { appointmentId: id, doctorId, scheduledStart: minutesAgo(arrivedMinutesAgo ?? 0), arrivedAt, waitingStartedAt: arrivedAt };
}

describe("turnNearCandidates", () => {
  test("tells the first three in line, in arrival order, and nobody further back", () => {
    const waiting = ["a", "b", "c", "d", "e"].map((id, index) => patient(id, "dr-1", 60 - index * 5));
    expect(turnNearCandidates(waiting, NOW).sort()).toEqual(["a", "b", "c"]);
    expect(TURN_NEAR_MAX_AHEAD).toBe(2);
  });

  test("each doctor has their own queue", () => {
    const waiting = [
      patient("a1", "dr-1", 40), patient("a2", "dr-1", 35), patient("a3", "dr-1", 30), patient("a4", "dr-1", 25),
      patient("b1", "dr-2", 20), patient("b2", "dr-2", 15),
    ];
    expect(turnNearCandidates(waiting, NOW).sort()).toEqual(["a1", "a2", "a3", "b1", "b2"]);
  });

  test("someone who has only just checked in is not messaged at the desk", () => {
    const waiting = [patient("old", "dr-1", 30), patient("fresh", "dr-1", 1)];
    expect(turnNearCandidates(waiting, NOW)).toEqual(["old"]);
    const justOver = [patient("edge", "dr-1", TURN_NEAR_MIN_WAIT_MS / MINUTE_MS)];
    expect(turnNearCandidates(justOver, NOW)).toEqual(["edge"]);
  });

  test("a patient with no arrival time has no place in an arrival-ordered queue", () => {
    expect(turnNearCandidates([patient("ghost", "dr-1", null), patient("real", "dr-1", 20)], NOW)).toEqual(["real"]);
  });

  test("an empty queue tells nobody, and the input is left as it was", () => {
    expect(turnNearCandidates([], NOW)).toEqual([]);
    const waiting = [patient("late", "dr-1", 10), patient("early", "dr-1", 50)];
    const before = waiting.map((row) => row.appointmentId);
    turnNearCandidates(waiting, NOW);
    expect(waiting.map((row) => row.appointmentId)).toEqual(before);
  });
});
