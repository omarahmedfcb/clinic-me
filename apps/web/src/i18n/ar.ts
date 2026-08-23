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
 * Formats integer minor units as a currency amount. Money is never a float anywhere in this system
 * (CLAUDE.md); the division happens here, at the last possible moment, purely for display.
 *
 * The currency code is a parameter because it lives in `tenants.currency` — there is deliberately
 * no hardcoded "EGP" in this codebase. Latin digits are used because that is what Egyptian clinics
 * read in software, and `.numeric` keeps the amount left-to-right inside Arabic text.
 */
export function formatMinor(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency,
    numberingSystem: "latn",
    minimumFractionDigits: 2,
  }).format(amountMinor / 100);
}
