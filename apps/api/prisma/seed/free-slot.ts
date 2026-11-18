// The seed's record stories book a doctor's visit in the first free 20 minutes of a day, 09:00 to 22:00 in the clinic's zone, so a story never
// lands on the generated diary (no_double_booking). Deterministic: it reads only the rows already written.
import type { TransactionClient } from "../../src/prisma/with-tenant.ts";
import { zonedWallClockToUtc } from "./zoned-time.ts";

export async function firstFreeSlot(tx: TransactionClient, doctorId: string, day: { y: number; m: number; d: number }, timeZone: string): Promise<Date> {
  for (let quarter = 9 * 4; quarter < 22 * 4; quarter += 1) {
    const start = zonedWallClockToUtc(day.y, day.m, day.d, Math.floor(quarter / 4), (quarter % 4) * 15, timeZone);
    const end = new Date(start.getTime() + 20 * 60_000);
    if ((await tx.appointment.count({ where: { doctorId, scheduledStart: { lt: end }, scheduledEnd: { gt: start } } })) === 0) return start;
  }
  throw new Error(`seed: no free 20 minutes for doctor ${doctorId} on ${day.y}-${day.m}-${day.d}`);
}
