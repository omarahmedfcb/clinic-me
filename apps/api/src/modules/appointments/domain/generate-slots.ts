import type { GenerateSlotsInput, Slot } from "./types.ts";

/**
 * Pure, deterministic, zero I/O. PHASE-2.md §7 defines the ten steps; ARCHITECTURE.md §9 is
 * corrected to match.
 *
 * **Not implemented yet, on purpose.** PHASE-2.md §4/Q8 condition 3 requires the two DST
 * regression tests to be written and committed *red*, before the cross-midnight feature they
 * specify. `test/unit/slot-engine-dst.spec.ts` is that specification. It fails against this stub,
 * and the failure is the point: the tests describe Egypt's two 2026 midnight transitions in real
 * UTC instants, and an implementation that quietly gets them wrong would otherwise look finished.
 *
 * The order of operations to implement, from §7:
 *
 *   1. Resolve the weekday of `date` AND of `date - 1` in `timezone`
 *   2. Expand templates valid on either day into wall-clock windows, anchored to the date their
 *      session began on; `endTime <= startTime` runs into the following day. Union overlaps
 *   3. Union in EXTRA_AVAILABILITY windows, same anchoring
 *   4. Subtract breaks
 *   5. Subtract BLOCKED and HOLIDAY, which always win, matched on the session's ANCHOR date
 *   6. Keep only windows anchored to `date`
 *   7. Subtract occupied ranges under engineOccupies
 *   8. Convert free windows to instants through `timezone`, applying the nonexistent/ambiguous
 *      local-time rules
 *   9. Step by granularityMinutes from each window start; keep [t, t + duration] only where it
 *      fits entirely inside that window
 *  10. Drop slots starting at or before now + leadMinutes
 *
 * Steps 2 and 8 are deliberately far apart: expansion is wall-clock arithmetic that cannot fail,
 * and every timezone hazard is concentrated in the single conversion the DST tests target.
 */
export function generateSlots(_input: GenerateSlotsInput): Slot[] {
  throw new Error(
    "generateSlots() is not implemented. PHASE-2.md Q8 condition 3 requires the DST regression " +
      "tests to be committed red before the cross-midnight feature — see " +
      "test/unit/slot-engine-dst.spec.ts, which is the specification this must satisfy.",
  );
}
