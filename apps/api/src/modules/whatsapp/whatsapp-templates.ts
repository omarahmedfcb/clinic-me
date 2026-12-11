// The WhatsApp message templates the platform sends on its own initiative, and the one place their
// wording lives.
//
// A template is the only way to message a patient outside Meta's 24-hour customer-service window, and
// the three things sent here -- a reminder, a cancellation notice, a documents link -- go to people who
// have not written recently. Templates belong to a clinic's WhatsApp Business Account, so the text below
// is what `scripts/whatsapp-templates.ts` submits to each clinic's WABA for review, and the same
// definitions build the send. One source for both is what stops an approved template and the
// parameters we send it from drifting apart.
//
// All of them are UTILITY: each is about something the patient already booked or attended. Meta's
// review is stricter about promotional wording, and nothing here is promotional.
//
// A template's wording or buttons cannot be changed once it is approved, so a change is a new template under
// a new name (the "_v2" names below). The previous templates stay approved on Meta, and a message already
// delivered with them keeps working: its buttons carry the same `rem:` payloads this file still parses.
//
// Arabic only, for now. The clinic's patients are Arabic speakers and the platform's own letterhead is
// the only English text it prints (PHASE-4.md Q45); a second language is a second set of approvals
// per clinic, which is a cost that should be chosen rather than defaulted into.

import type { WhatsAppTemplateSend } from "./whatsapp-graph-client.ts";

export const TEMPLATE_LANGUAGE = "ar";

export type TemplateKey =
  | "reminderWithDeadline"
  | "reminderPlain"
  | "autoCancelled"
  | "callIn"
  | "visitDocuments"
  | "patientSheet"
  | "vaccineDue"
  | "bookingConfirmed"
  | "doctorDayOff"
  | "staffAttendanceLink"
  | "bookingRescheduled"
  | "bookingCancelled"
  | "noShowFollowup"
  | "queueTurnNear";

/** Every template's last line (ruled 2026-11-18); the inbound «إيقاف» withdraws consent (whatsapp-stop.ts). */
export const OPT_OUT_LINE = "للإيقاف أرسل: إيقاف";

interface TemplateDefinition {
  name: string;
  /** The name Meta approved before the opt-out line; sent until WHATSAPP_OPT_OUT_TEMPLATES=approved switches every template at once. */
  approvedName?: string;
  body: string;
  /** One example per `{{n}}`, which Meta requires to review a template. */
  examples: string[];
  /** Quick-reply button labels (max 20 characters each), in order. */
  quickReplies?: string[];
  /** A URL button: its label, and the address the dynamic part is appended to. */
  urlButton?: { label: string; path?: "d" | "s" | "w" };
}

export const TEMPLATES: Record<TemplateKey, TemplateDefinition> = {
  // {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} date and time, {{5}} the confirm-by time.
  reminderWithDeadline: {
    name: "appointment_reminder_confirm_v3",
    approvedName: "appointment_reminder_confirm_v2",
    body:
      "مرحباً {{1}}، نذكّرك بموعدك في {{2}} مع {{3}} يوم {{4}}.\n" +
      "يرجى تأكيد حضورك قبل الساعة {{5}}، وإلا سيتم إلغاء الموعد تلقائياً لإتاحته لمريض آخر. " +
      "يمكنك أيضاً تعديل الموعد أو إلغاءه من الأزرار أدناه.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص", "8:30 ص"],
    quickReplies: ["تأكيد الحضور", "تعديل الموعد", "إلغاء الموعد"],
  },
  // The same reminder for an appointment that will not be cancelled if nobody answers.
  reminderPlain: {
    name: "appointment_reminder_v3",
    approvedName: "appointment_reminder_v2",
    body:
      "مرحباً {{1}}، نذكّرك بموعدك في {{2}} مع {{3}} يوم {{4}}.\n" +
      "يرجى تأكيد حضورك، أو تعديل الموعد أو إلغاءه إن لم تتمكن من الحضور.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص"],
    quickReplies: ["تأكيد الحضور", "تعديل الموعد", "إلغاء الموعد"],
  },
  // {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} date and time.
  autoCancelled: {
    name: "appointment_auto_cancelled_v2",
    approvedName: "appointment_auto_cancelled",
    body:
      "مرحباً {{1}}، تم إلغاء موعدك في {{2}} مع {{3}} يوم {{4}} لأننا لم نتلقَّ تأكيداً لحضورك.\n" +
      "يمكنك حجز موعد جديد في أي وقت بإرسال رسالة هنا.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص"],
  },
  // {{1}} first name, {{2}} where to go: the room, or the doctor when the room is not recorded.
  // Meta rejects a body that starts or ends with a variable, and reclassifies friendly filler as
  // MARKETING, so the closing words state what happens next instead of wishing the patient well.
  callIn: {
    name: "patient_call_in_v3",
    approvedName: "patient_call_in_v2",
    body: "مرحباً {{1}}، حان دورك الآن. تفضّل بالدخول إلى {{2}} لبدء الكشف.",
    examples: ["أحمد", "غرفة 2 - د. محمد علي"],
  },
  // {{1}} first name, {{2}} clinic, {{3}} how many days the link stays valid.
  visitDocuments: {
    name: "visit_documents_v3",
    approvedName: "visit_documents_v2",
    body:
      "مرحباً {{1}}، شكراً لزيارتك {{2}}.\n" +
      "تجد في الرابط أدناه الروشتة وطلب الفحوصات والإجازة المرضية (إن وُجدت) الخاصة بزيارتك ويمكنك تحميلها. الرابط صالح لمدة {{3}} يوماً.",
    examples: ["أحمد", "عيادة النور", "30"],
    urlButton: { label: "عرض المستندات" },
  },
  // CHARTS-DESIGN §17.3: {{1}} first name, {{2}} clinic, {{3}} the sheet's title, {{4}} days the link works. Sent only under the name in
  // WHATSAPP_PATIENT_SHEET_TEMPLATE once approved; the button opens /s/<token>, that one sheet.
  patientSheet: {
    name: "patient_sheet_v1",
    body: "مرحباً {{1}}، أرسلت لك {{2}} {{3}}. يمكنك فتحه وتحميله من الرابط أدناه، والرابط صالح لمدة {{4}} يوماً.",
    examples: ["أحمد", "عيادة النور", "وصفة النظارة", "30"],
    urlButton: { label: "عرض المستند", path: "s" },
  },
  // CHARTS-DESIGN §5.5: {{1}} the vaccine, {{2}} the child's first name, {{3}} the due date, {{4}} clinic. Sent only under the name in
  // WHATSAPP_VACCINE_DUE_TEMPLATE, once the founder has it approved; the name here is what the submission script proposes.
  vaccineDue: {
    name: "vaccine_due_reminder_v1",
    body:
      "مرحباً، نذكّركم بموعد جرعة {{1}} للطفل {{2}} يوم {{3}}.\n" +
      "يمكنكم حجز موعد في {{4}} بالرد على هذه الرسالة.",
    examples: ["شلل الأطفال بالفم", "يوسف", "الأحد 18 أكتوبر", "عيادة النور"],
  },
  // SCHEDULE-DESIGN Q1 (ruled 2026-11-16): {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} date, {{5}} time. On a desk booking
  // and on the doctor's approval of one; sent only under the name in WHATSAPP_BOOKING_CONFIRMED_TEMPLATE once approved.
  bookingConfirmed: {
    name: "booking_confirmed_v1",
    body: "مرحبًا {{1}}، تم تأكيد موعدك في {{2}} مع {{3}} يوم {{4}} الساعة {{5}}. في انتظارك.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر", "10:30 ص"],
  },
  // SCHEDULE-DESIGN Q11: {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} date and time. The doctor's day off cancelled the booking;
  // sent only under the name in WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE once approved.
  doctorDayOff: {
    name: "doctor_day_off_v1",
    body: "مرحبًا {{1}}، نعتذر عن إلغاء موعدك في {{2}} مع {{3}} يوم {{4}} لظرف طارئ. للحجز في موعد آخر، رُدّ على هذه الرسالة وسنتواصل معك.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص"],
  },
  // ATTENDANCE-DESIGN v2 §2: {{1}} first name, {{2}} clinic. The staff member's personal attendance link, /w/<token>; sent only under
  // the name in WHATSAPP_STAFF_LINK_TEMPLATE once approved.
  staffAttendanceLink: {
    name: "staff_attendance_link_v1",
    body: "مرحبًا {{1}}، هذا رابط الحضور الخاص بك في {{2}}. افتحه من هاتفك الشخصي فقط، فهو يعمل على جهاز واحد.",
    examples: ["منى", "عيادة النور"],
    urlButton: { label: "فتح رابط الحضور", path: "w" },
  },
  // The desk moved a booking: {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} the NEW date and time. Sent only under the name in
  // WHATSAPP_BOOKING_RESCHEDULED_TEMPLATE once approved. A patient who moved it in the chat was already told there.
  bookingRescheduled: {
    name: "booking_rescheduled_v1",
    body: "مرحباً {{1}}، تم تغيير موعدك في {{2}} مع {{3}} إلى يوم {{4}}. إذا لم يناسبك الموعد الجديد، يمكنك الرد على هذه الرسالة وسنتواصل معك.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص"],
  },
  // The desk cancelled a booking: {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} the date and time it was for. Sent only under
  // the name in WHATSAPP_BOOKING_CANCELLED_TEMPLATE once approved. Not the auto-cancel (its own template) nor a doctor's day off.
  bookingCancelled: {
    name: "booking_cancelled_v1",
    body: "مرحباً {{1}}، تم إلغاء موعدك في {{2}} مع {{3}} يوم {{4}}. للحجز في موعد آخر، يمكنك الرد على هذه الرسالة وسنساعدك.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص"],
  },
  // A patient marked absent: {{1}} first name, {{2}} clinic, {{3}} doctor, {{4}} the date and time of the missed appointment. Sent only
  // under the name in WHATSAPP_NO_SHOW_FOLLOWUP_TEMPLATE once approved. It states what happened and offers a new booking; it does not blame.
  noShowFollowup: {
    name: "no_show_followup_v1",
    body: "مرحباً {{1}}، لم نتمكن من استقبالك في موعدك في {{2}} مع {{3}} يوم {{4}}. للحجز في موعد جديد، يمكنك الرد على هذه الرسالة وسنساعدك.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي", "الأحد 18 أكتوبر الساعة 10:30 ص"],
  },
  // A patient waiting at the clinic is nearly next: {{1}} first name, {{2}} clinic, {{3}} doctor. Sent only under the name in
  // WHATSAPP_QUEUE_TURN_NEAR_TEMPLATE once approved. No count of who is ahead: the queue can move between the check and the delivery.
  queueTurnNear: {
    name: "queue_turn_near_v1",
    body: "مرحباً {{1}}، اقترب دورك في {{2}} مع {{3}}. يرجى البقاء بالقرب من غرفة الكشف حتى يتم النداء عليك.",
    examples: ["أحمد", "عيادة النور", "د. محمد علي"],
  },
};

/** The payload prefix on a reminder's buttons. `rem:c:<intentId>` confirms, `rem:e:<intentId>` edits (moves
 *  the appointment), `rem:x:<intentId>` cancels. */
export const REMINDER_PAYLOAD_PREFIX = "rem:";

/** In the order the buttons appear on the template: confirm, edit, cancel. */
export function reminderPayloads(intentId: string): [string, string, string] {
  return [
    `${REMINDER_PAYLOAD_PREFIX}c:${intentId}`,
    `${REMINDER_PAYLOAD_PREFIX}e:${intentId}`,
    `${REMINDER_PAYLOAD_PREFIX}x:${intentId}`,
  ];
}

export interface ParsedReminderPayload {
  action: "confirm" | "edit" | "cancel";
  intentId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `null` for anything that is not exactly what `reminderPayloads` produced. */
export function parseReminderPayload(payload: string | undefined): ParsedReminderPayload | null {
  if (payload === undefined || !payload.startsWith(REMINDER_PAYLOAD_PREFIX)) return null;
  const [, action, intentId] = payload.split(":");
  if ((action !== "c" && action !== "e" && action !== "x") || intentId === undefined || !UUID.test(intentId)) return null;
  return { action: action === "c" ? "confirm" : action === "e" ? "edit" : "cancel", intentId };
}

/**
 * Meta refuses a parameter containing a newline, a tab, or more than four spaces in a row. A patient's
 * or a doctor's name is typed by a person, so this runs on every parameter instead of trusting it.
 */
export function cleanParam(value: string): string {
  const cleaned = value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return cleaned === "" ? "-" : cleaned.slice(0, 120);
}

export const optOutTemplatesApproved = (env: NodeJS.ProcessEnv = process.env): boolean => env["WHATSAPP_OPT_OUT_TEMPLATES"]?.trim() === "approved";
export const sendingName = (definition: TemplateDefinition, env: NodeJS.ProcessEnv = process.env): string =>
  definition.approvedName !== undefined && !optOutTemplatesApproved(env) ? definition.approvedName : definition.name;
export const submittedBody = (definition: TemplateDefinition): string => `${definition.body}\n${OPT_OUT_LINE}`;

export function buildTemplateSend(
  key: TemplateKey,
  input: { params: string[]; quickReplyPayloads?: string[]; urlButtonSuffix?: string },
): WhatsAppTemplateSend {
  const definition = TEMPLATES[key];
  const expected = definition.examples.length;
  if (input.params.length !== expected) {
    throw new Error(`Template ${definition.name} takes ${expected} parameters, got ${input.params.length}.`);
  }
  const buttonIndex = definition.quickReplies?.length ?? 0;
  return {
    name: sendingName(definition),
    language: TEMPLATE_LANGUAGE,
    bodyParams: input.params.map(cleanParam),
    ...(input.quickReplyPayloads === undefined ? {} : { quickReplyPayloads: input.quickReplyPayloads }),
    ...(input.urlButtonSuffix === undefined ? {} : { urlButtonSuffix: input.urlButtonSuffix, urlButtonIndex: buttonIndex }),
  };
}

/** Meta's submission shape for one template. `appUrl` is the public web address the documents button opens. */
export function templateSubmission(
  key: TemplateKey,
  appUrl: string,
): { name: string; language: string; category: "UTILITY"; components: unknown[] } {
  const definition = TEMPLATES[key];
  const components: unknown[] = [
    { type: "BODY", text: submittedBody(definition), example: { body_text: [definition.examples] } },
  ];

  const buttons: unknown[] = [];
  for (const label of definition.quickReplies ?? []) {
    if (label.length > 20) throw new Error(`Template ${definition.name}: button label over 20 characters: ${label}`);
    buttons.push({ type: "QUICK_REPLY", text: label });
  }
  if (definition.urlButton !== undefined) {
    const base = appUrl.replace(/\/+$/, "");
    buttons.push({
      type: "URL",
      text: definition.urlButton.label,
      url: `${base}/${definition.urlButton.path ?? "d"}/{{1}}`,
      example: [`${base}/${definition.urlButton.path ?? "d"}/example-token`],
    });
  }
  if (buttons.length > 0) components.push({ type: "BUTTONS", buttons });

  return { name: definition.name, language: TEMPLATE_LANGUAGE, category: "UTILITY", components };
}

export const ALL_TEMPLATE_KEYS = Object.keys(TEMPLATES) as TemplateKey[];

/** "أحمد محمد علي" -> "أحمد". A greeting with the whole of a long name reads as a form letter. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/**
 * "الأحد 18 أكتوبر الساعة 10:30 ص", in the clinic's own clock. Western digits on purpose: they read the
 * same on every phone, and an Arabic-Indic digit is the first thing a font fallback gets wrong.
 */
export function printedDateTime(instant: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(instant);
  return `${day} الساعة ${printedTime(instant, timeZone)}`;
}

/** "الأحد 18 أكتوبر" for a calendar date (YYYY-MM-DD), which has no zone of its own. */
export function printedDate(isoDate: string): string {
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${isoDate}T00:00:00Z`));
}

export function printedTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(
    instant,
  );
}
