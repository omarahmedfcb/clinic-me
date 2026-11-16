// Vitals on the seed's completed visits, so a review build has trends to draw (CHARTS-DESIGN §6). Its own fixed-seed PRNG: adding them
// moves no other seeded value. A patient keeps a baseline across visits and drifts a little at each, so a line reads like one person.
import { Prng } from "./prng.ts";

interface Baseline { weightKg: number; systolic: number; diastolic: number; pulseBpm: number }

const round1 = (n: number) => Math.round(n * 10) / 10;

export function seededVitals(visits: ReadonlyArray<{ patientId: string }>): Array<Record<string, number>> {
  const rng = new Prng(0x7e3d5);
  const baselines = new Map<string, Baseline>();
  return visits.map(({ patientId }) => {
    const previous = baselines.get(patientId) ?? {
      weightKg: rng.int(550, 950) / 10, systolic: rng.int(110, 145), diastolic: rng.int(70, 92), pulseBpm: rng.int(64, 92),
    };
    const now: Baseline = {
      weightKg: round1(previous.weightKg + (rng.next() - 0.5) * 1.2),
      systolic: previous.systolic + rng.int(-6, 6),
      diastolic: previous.diastolic + rng.int(-4, 4),
      pulseBpm: previous.pulseBpm + rng.int(-6, 6),
    };
    baselines.set(patientId, now);
    return rng.chance(0.5) ? { ...now, temperatureC: round1(36.5 + rng.next() * 0.8) } : { ...now };
  });
}
