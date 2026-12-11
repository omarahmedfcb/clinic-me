// Messages held until their approved template is named in the environment, like VACCINE_DUE (SCHEDULE-DESIGN Q1, Q11). Unset, an
// intent waits rather than sends or fails; the env names are the approved names on Meta, which may differ from the proposed ones.
export const HELD_TEMPLATE_ENV = {
  BOOKING_CONFIRMED: "WHATSAPP_BOOKING_CONFIRMED_TEMPLATE",
  DOCTOR_DAY_OFF: "WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE",
  PATIENT_SHEET: "WHATSAPP_PATIENT_SHEET_TEMPLATE",
  STAFF_LINK: "WHATSAPP_STAFF_LINK_TEMPLATE",
  BOOKING_RESCHEDULED: "WHATSAPP_BOOKING_RESCHEDULED_TEMPLATE",
  BOOKING_CANCELLED: "WHATSAPP_BOOKING_CANCELLED_TEMPLATE",
  NO_SHOW_FOLLOWUP: "WHATSAPP_NO_SHOW_FOLLOWUP_TEMPLATE",
  QUEUE_TURN_NEAR: "WHATSAPP_QUEUE_TURN_NEAR_TEMPLATE",
} as const;

export type HeldKind = keyof typeof HELD_TEMPLATE_ENV;

export const isHeldKind = (kind: string): kind is HeldKind => kind in HELD_TEMPLATE_ENV;

export function heldTemplateName(kind: HeldKind, env: NodeJS.ProcessEnv = process.env): string | null {
  const name = env[HELD_TEMPLATE_ENV[kind]]?.trim();
  return name === undefined || name === "" ? null : name;
}
