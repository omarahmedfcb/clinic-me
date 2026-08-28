import { subtract, union, type Interval } from "./interval.ts";
import { engineOccupies, occupiedFootprint } from "./occupancy.ts";
import type {
  GenerateSlotsInput,
  ScheduleBreakRow,
  ScheduleExceptionRow,
  ScheduleTemplateRow,
  Slot,
  WallClock,
} from "./types.ts";
import { addDays, offsetMinutesAt, resolveBoundary, weekdayOf } from "./zoned-time.ts";

/**
 * Pure, deterministic, zero I/O. PHASE-2.md §7.
 *
 * ## The shape of the algorithm, and why it is in two halves
 *
 * Steps 1–6 are arithmetic on **wall clock** and cannot fail: a template says 22:00 and that means
 * twenty-two o'clock whatever the offset does that night. Steps 7–10 work in **instants**. Every
 * timezone hazard lives in the single conversion between them, which is what `slot-engine-dst`
 * targets. Spreading zone-awareness through the whole pipeline is how DST bugs get written.
 *
 * A consequence worth naming, because it makes the hard cases correct *by construction* rather
 * than by special-casing: once the window is a pair of instants, stepping by granularity through
 * real time automatically skips a spring-forward gap (those instants do not exist) and
 * automatically covers a fall-back hour twice (those instants both do). Neither case is handled;
 * both are simply true.
 *
 * ## Occupancy is subtracted in instant space, not wall clock
 *
 * §7 originally ordered this the other way round, and that was a bug — corrected here and in the
 * document. On the evening the clocks go back, an appointment at 23:30 EEST and another at 23:30
 * EET are an hour apart in real time and identical in wall clock. Subtracting in wall-clock space
 * would remove both occurrences when only one is booked, silently deleting a bookable half hour.
 */
export function generateSlots(input: GenerateSlotsInput): Slot[] {
  const { timezone, date, doctorId, granularityMinutes, service, leadMinutes, now } = input;

  if (granularityMinutes <= 0 || service.durationMinutes <= 0) return [];

  // Q27: sort every input before use. Prisma returns rows in whatever order Postgres gives, which
  // is stable in practice and guaranteed nowhere, and this function claims to be deterministic.
  const templates = [...input.templates].sort(byId);
  const breaks = [...input.breaks].sort(byId);
  const exceptions = [...input.exceptions].sort(byId);
  const appointments = [...input.existingAppointments].sort(byId);

  // Step 1 & 6: a session that began yesterday can still be running today, so both days are
  // expanded — but only sessions anchored to `date` survive, per Q8b. Anchoring by session is what
  // lets one BLOCKED row on Thursday close the whole Thursday night clinic.
  const anchors = [addDays(date, -1), date];

  let windows: Interval[] = [];
  for (const anchor of anchors) {
    if (anchor !== date) continue; // step 6, applied early: yesterday's session is yesterday's
    windows = union([
      ...expandTemplates(templates, anchor, doctorId), // step 2
      ...expandExtraAvailability(exceptions, anchor, doctorId), // step 3
    ]);
    windows = subtract(windows, expandBreaks(templates, breaks, anchor, doctorId)); // step 4
    windows = subtract(windows, expandBlocks(exceptions, anchor, doctorId)); // step 5
  }
  if (windows.length === 0) return [];

  // Step 7: wall clock -> instants. The only zone-aware line in the pipeline.
  const instantWindows: Interval[] = windows.map((w) => ({
    start: resolveBoundary(date, w.start, timezone, "start").getTime(),
    end: resolveBoundary(date, w.end, timezone, "end").getTime(),
  }));

  // Step 8: subtract what is taken, in instant space.
  const taken = appointments
    .filter((a) => a.doctorId === doctorId && engineOccupies(a))
    .map(occupiedFootprint);
  const free = subtract(instantWindows, taken);

  // Steps 9 & 10.
  const durationMs = service.durationMinutes * 60_000;
  const stepMs = granularityMinutes * 60_000;
  const earliest = now.getTime() + leadMinutes * 60_000;

  const slots: Slot[] = [];
  for (const window of free) {
    // Q19: the grid anchors to the window start, not the hour. A window opening at 09:07 offers
    // 09:07. Hour-anchoring silently discards the first fragment of every odd window.
    for (let start = window.start; start + durationMs <= window.end; start += stepMs) {
      if (start <= earliest) continue;
      const at = new Date(start);
      slots.push({
        doctorId,
        start: at,
        end: new Date(start + durationMs),
        utcOffsetMinutes: offsetMinutesAt(at, timezone),
        sessionDate: date,
      });
    }
  }
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `HH:mm` to minutes from local midnight. */
function toMinutes(wall: WallClock): number {
  const [h, m] = wall.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

/**
 * A window's end, expressed in minutes from the anchor date's midnight.
 *
 * `end <= start` means the session crosses midnight and finishes on the following day, which
 * PHASE-2.md Q8 rules is valid rather than a data error — evening clinics running past midnight
 * are ordinary in Egypt. Adding 1440 rather than rejecting is the whole of that support here.
 */
function endMinutes(start: number, end: number): number {
  return end <= start ? end + 1440 : end;
}

/** Does this exception or template apply to this doctor? `null` means every doctor (Q13). */
const appliesToDoctor = (rowDoctorId: string | null, doctorId: string): boolean =>
  rowDoctorId === null || rowDoctorId === doctorId;

function templateAppliesOn(template: ScheduleTemplateRow, anchor: string, doctorId: string): boolean {
  if (template.doctorId !== doctorId) return false;
  if (template.weekday !== weekdayOf(anchor)) return false;
  // Q7: both bounds inclusive. A human writing "valid to 30 September" means the 30th is a
  // working day, and half-open is the convention people get wrong.
  if (anchor < template.validFrom) return false;
  if (template.validTo !== null && anchor > template.validTo) return false;
  return true;
}

function expandTemplates(
  templates: ScheduleTemplateRow[],
  anchor: string,
  doctorId: string,
): Interval[] {
  return templates
    .filter((t) => templateAppliesOn(t, anchor, doctorId))
    .map((t) => {
      const start = toMinutes(t.startTime);
      return { start, end: endMinutes(start, toMinutes(t.endTime)) };
    });
}

/**
 * Breaks, normalised into their own template's session.
 *
 * A break at 00:30 on a 22:00–02:00 template belongs after midnight, not eighteen hours earlier,
 * so a break starting before its template does is pushed into the following day. Without this a
 * night clinic's break would subtract from nothing and quietly stay bookable.
 */
function expandBreaks(
  templates: ScheduleTemplateRow[],
  breaks: ScheduleBreakRow[],
  anchor: string,
  doctorId: string,
): Interval[] {
  const active = new Map(
    templates.filter((t) => templateAppliesOn(t, anchor, doctorId)).map((t) => [t.id, t]),
  );
  const out: Interval[] = [];
  for (const b of breaks) {
    const template = active.get(b.scheduleTemplateId);
    if (template === undefined) continue;
    const templateStart = toMinutes(template.startTime);
    let start = toMinutes(b.startTime);
    if (start < templateStart) start += 1440;
    out.push({ start, end: endMinutes(start, toMinutes(b.endTime) + (start >= 1440 ? 1440 : 0)) });
  }
  return out;
}

function expandExtraAvailability(
  exceptions: ScheduleExceptionRow[],
  anchor: string,
  doctorId: string,
): Interval[] {
  return exceptions
    .filter(
      (e) =>
        e.type === "EXTRA_AVAILABILITY" &&
        e.date === anchor &&
        appliesToDoctor(e.doctorId, doctorId) &&
        e.startTime !== null &&
        e.endTime !== null,
    )
    .map((e) => {
      const start = toMinutes(e.startTime!);
      return { start, end: endMinutes(start, toMinutes(e.endTime!)) };
    });
}

/**
 * `BLOCKED` and `HOLIDAY`, which **always win** over extra availability (Q12).
 *
 * Stated as a rule and implemented as one: this is subtracted after everything is unioned, so it
 * cannot lose to ordering. Null times mean the whole session, which is why a whole-day BLOCKED
 * plus an EXTRA_AVAILABILITY window gives "I work only this evening" without a second concept.
 */
function expandBlocks(
  exceptions: ScheduleExceptionRow[],
  anchor: string,
  doctorId: string,
): Interval[] {
  return exceptions
    .filter(
      (e) =>
        (e.type === "BLOCKED" || e.type === "HOLIDAY") &&
        e.date === anchor &&
        appliesToDoctor(e.doctorId, doctorId),
    )
    .map((e) => {
      if (e.startTime === null || e.endTime === null) return { start: 0, end: 2880 };
      const start = toMinutes(e.startTime);
      return { start, end: endMinutes(start, toMinutes(e.endTime)) };
    });
}
