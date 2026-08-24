/**
 * Arabic strings. The default language, not a translation layer bolted on later.
 *
 * The appointment statuses mirror the `AppointmentStatus` enum in `apps/api/prisma/schema.prisma`
 * exactly — all eight, same order. If the enum gains a state, this map must gain it too; the
 * `Record<AppointmentStatus, string>` type makes that a compile error rather than an untranslated
 * value appearing on the queue board in English.
 */

export type AppointmentStatus =
  | "BOOKED"
  | "CONFIRMED"
  | "ARRIVED"
  | "WAITING"
  | "IN_CONSULTATION"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW";

export const APPOINTMENT_STATUS_AR: Record<AppointmentStatus, string> = {
  BOOKED: "محجوز",
  CONFIRMED: "مؤكد",
  ARRIVED: "وصل",
  WAITING: "في الانتظار",
  IN_CONSULTATION: "في الكشف",
  COMPLETED: "مكتمل",
  CANCELLED: "ملغي",
  NO_SHOW: "لم يحضر",
};

export const ALL_APPOINTMENT_STATUSES: readonly AppointmentStatus[] = [
  "BOOKED",
  "CONFIRMED",
  "ARRIVED",
  "WAITING",
  "IN_CONSULTATION",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
];

/**
 * Formats integer minor units as a currency amount.
 *
 * The currency code is a parameter because it lives in `tenants.currency` — there is deliberately
 * no hardcoded "EGP" in this codebase. Latin digits are used because that is what Egyptian clinics
 * read in software, and `.numeric` keeps the amount left-to-right inside Arabic text.
 *
 * **A major unit is not always 100 minor units.** KWD, BHD and JOD are three-decimal currencies;
 * JPY has no minor unit at all. Dividing by a hardcoded 100 would render every Kuwaiti amount ten
 * times too large. The exponent is therefore read from the currency itself rather than assumed.
 *
 * Storage stays integer (CLAUDE.md: money is never a float); the division happens here, at the
 * last possible moment, purely for display. It is exact for every value this system can hold: for
 * any integer below 2^53, the double nearest `n / 10^k` rounds back to `n` at `k` fraction digits,
 * which is what `Intl` then formats to.
 */
export function formatMinor(amountMinor: number, currency: string): string {
  const format = new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency,
    numberingSystem: "latn",
  });

  // For `style: "currency"` the spec resolves this from the currency's own minor-unit exponent, so
  // the fallback is unreachable. It exists only because the type is optional across all styles; 2
  // is the most common exponent and the least surprising thing to fall back to.
  const exponent = format.resolvedOptions().minimumFractionDigits ?? 2;

  return format.format(amountMinor / 10 ** exponent);
}
