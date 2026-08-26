/**
 * The appointment state machine's states, mirroring the `AppointmentStatus` enum in
 * `apps/api/prisma/schema.prisma` exactly -- all eight, same order.
 *
 * This is domain vocabulary, not interface text, which is why it no longer lives under `i18n/`.
 * Its Arabic labels are ordinary catalogue entries keyed `appointment.status.*`, and
 * `strings.spec` asserts every state has one -- so a new state added to the enum surfaces as a
 * missing key rather than as an English identifier appearing on the queue board.
 */
export const ALL_APPOINTMENT_STATUSES = [
  "BOOKED",
  "CONFIRMED",
  "ARRIVED",
  "WAITING",
  "IN_CONSULTATION",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
] as const;

export type AppointmentStatus = (typeof ALL_APPOINTMENT_STATUSES)[number];
