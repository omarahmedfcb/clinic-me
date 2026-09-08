// dd/mm/yyyy typed by hand, with the age computed beside it. Q31.
// A picker is slow for a birthday forty years ago; the age is how a wrong decade gets noticed.

export type DateProblem = "FORMAT" | "IMPOSSIBLE" | "FUTURE";

export type TypedDate =
  | { ok: true; iso: string }
  | { ok: false; problem: DateProblem };

/**
 * Parses `dd/mm/yyyy`. Day-first because that is how the date is written in Egypt, and a field that
 * silently accepted `03/04` either way would record the wrong month for nine days in twelve.
 */
export function parseTypedDate(input: string, today: Date): TypedDate {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input.trim());
  if (match === null) return { ok: false, problem: "FORMAT" };

  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Built in UTC and read back, so 31/02 fails rather than rolling into March.
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  if (!real) return { ok: false, problem: "IMPOSSIBLE" };

  // Past years only (Q31). Today is allowed: a newborn registered on the day of birth is ordinary.
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  if (date.getTime() > todayUtc) return { ok: false, problem: "FUTURE" };

  return { ok: true, iso: `${match[3]}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}` };
}

/** ISO back to what the field shows, so a national ID can fill a box a person then edits. */
export function formatTypedDate(iso: string | null): string {
  if (iso === null || iso === "") return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match === null ? "" : `${match[3]}/${match[2]}/${match[1]}`;
}
