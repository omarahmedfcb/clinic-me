/**
 * Refusal codes — the contract between the API and whatever renders for a human.
 *
 * Ruled 2026-09-06, on `docs/REFUSAL-MESSAGES-PROPOSAL.md`. Three parts:
 *
 * 1. **The API returns `{ code, params }` and no human sentence.** Not a message, not a `detail`,
 *    not an English fallback. The interface is Arabic and right-to-left; a server that ships the
 *    words has already decided the language, and it decided wrong for every screen this clinic
 *    uses.
 * 2. **Codes are split by what the user should DO next, not by the noun that was missing.**
 *    `NOT_FOUND` stays one code carrying a `resource` param, because "no such appointment" and "no
 *    such doctor" ask for the same next action — check what you clicked. A sentence earns its own
 *    code only when it asks for something different: `NO_VISIT_YET` means wait, `NO_CONTACT_RECORD`
 *    means go and add contact details, `SCOPE_TOO_NARROW` means ask an admin.
 * 3. **The client owns rendering**, from `apps/web/src/i18n/refusals.ts`. Arabic now, other locales
 *    later, with no server change.
 *
 * `docs/REFUSAL-CODES.md` is the human-readable source of truth and is generated from this file's
 * `REFUSAL_CODES`; `refusal-codes-conformance.spec.ts` fails when a code here has no Arabic entry
 * there, which is the guard that stops a refusal shipping untranslated.
 */

/**
 * Everything a refusal may carry, as values and never as prose.
 *
 * A phrase cannot be re-ordered for another language's grammar and Arabic re-orders a great deal,
 * so nothing here is a sentence fragment. Numbers, dates, ids and enum members only.
 */
export interface RefusalParams {
  /** Which kind of thing was missing. Rendered from the client's own noun table. */
  resource?: ResourceName;
  /** RECORD_IN_OTHER_BRANCH: the branch the record sits in, one the caller may select (BRANCHES-DESIGN §5). */
  branchId?: string;
  /** An appointment or transfer status, rendered from the client's existing status labels. */
  status?: string;
  /** The status the caller believed it had, for a lost race. */
  expected?: string;
  /** A state-machine event name. */
  event?: string;
  /** Statuses an event is legal from. */
  legalFrom?: string[];
  /** A count or a limit — days, bytes, appointments. */
  limit?: number;
  /** How many: the live bookings ahead in a branch that refuses suspension (step 8). */
  count?: number;
  /** The actual value that exceeded a limit. */
  actual?: number;
  /** An ISO date or instant the message needs. */
  at?: string;
  /** A second date, where a message names a range. */
  until?: string;
  /** A declared MIME type, and what the bytes actually were. */
  claimed?: string;
  detected?: string;
  /** The revision a row now carries, so a client that lost a compare-and-set can refetch once. */
  revision?: number;
  /** A name a uniqueness refusal is about -- the client quotes it back so the clash is obvious. */
  name?: string;
  /** ISO weekday, for a schedule refusal that names a day. */
  weekday?: number;
  /**
   * Time windows a refusal is about, as `HH:MM-HH:MM`.
   *
   * A value, not prose: it is not re-ordered by grammar and the client joins the list with its own
   * separator. It replaces two sentences that composed the same facts in English -- an admin
   * editing a week of templates needs to know *which two* clash, and dropping to a bare code would
   * have lost that.
   */
  windows?: string[];
  /** SERVICE_DAY_CAP_REACHED: the next clinic dates (ISO) on which the service still has room, offered instead. */
  days?: string[];
  /**
   * Which field a validation refusal is about. An enum member, not a label: the client owns the
   * Arabic for each, the same way `resource` works.
   */
  field?: FieldName;
  /** Every invalid field of a form at once (the eye record, 2026-11-18), each as `field` or `eye.field`; the client words each by its input. */
  fields?: string[];
  /** PRESCRIPTION_DOSE_REQUIRED: the 1-based line of the list that is incomplete. */
  line?: number;
}

/**
 * The fields a validation refusal can name.
 *
 * Only the platform console's, because it is the only surface whose client turns a validation
 * failure into a sentence — every other screen validates the same rules before it sends. Adding a
 * surface here means adding its field names and their Arabic, which the conformance spec enforces.
 */
export const FIELD_NAMES = [
  "name",
  "receiptPrefix",
  "slug",
  "timezone",
  "country",
  "currency",
  "address",
  "phone",
  "adminFullName",
  "adminPhone",
  "contactName",
  "contactPhone",
  "contactEmail",
  "contactRole",
  "agreedMonthlyMinor",
  "discountPercent",
  "notes",
  "startsOn",
  "endsOn",
  "renewalOn",
  "trialEndsOn",
  "subscriptionStartsOn",
  "operatorRole",
  "fullName",
  "totpCode",
  "expectedTime",
  "shiftEnd",
  "closedWeekdays",
  "quantity",
  // Patient intake, 2026-09-16: the first non-console surface here, because a phone that does not
  // parse is now refused rather than stored as typed.
  "phoneE164",
  "secondaryPhone",
  // Patient intake, 2026-10-12: a DTO rejection on any other intake field used to name nothing, so
  // reception saw only a generic "check the required fields" with no hint which one.
  "fullNameAr",
  "fullNameEn",
  "gender",
  "dateOfBirth",
  "nationality",
  "nationalId",
  "passportNumber",
  "governorate",
  "referralSource",
  "email",
  "relationshipToContact",
  // A10, 2026-09-19: a webhook URL that is not HTTPS, or that resolves into our own network.
  "webhookUrl",
  "requestedLimit",
  "branchIds",
  "decision",
  "operatorId",
  // CHARTS-DESIGN §11 (R1): the pregnancy record's episode and antenatal row.
  "lmp",
  "scanDate",
  "gravida",
  "closed",
  "outcome",
  "deliveryMode",
  "fetalHeartBpm",
  // CHARTS-DESIGN §12 (R2): the eye examination's numbers; PD is binocular, with an optional near PD (2026-11-18).
  "iop",
  "sphere",
  "cylinder",
  "axis",
  "add",
  "pd",
  "nearPd",
] as const;

export type FieldName = (typeof FIELD_NAMES)[number];

/** The nouns `NOT_FOUND` can be about. The client keeps the Arabic for each. */
export const RESOURCE_NAMES = [
  "appointment",
  "attachment",
  "branch",
  // A clinic, as the platform console names one. Distinct from "tenant", which is the schema's word
  // for it: the operator's screen says clinic, and so should the sentence they read.
  "clinic",
  // A visit's bill. Distinct from "visit": credit is applied to the charge, and a reader told the
  // visit was not found would look for the wrong thing.
  "charge",
  // A patient-reported issue over WhatsApp ("شكوى", 2026-09-29). Distinct from "patient": a
  // resolve call names the complaint, not the person who filed it.
  "complaint",
  "coverage",
  "doctor",
  "exception",
  "insuranceCompany",
  // The clinic's WhatsApp bot credential (2026-09-18). One live one per clinic, so both "already
  // issued" and "not found" need to be able to name it.
  "botCredential",
  // EXPENSES-DESIGN: one ledger row, named when a void finds nothing to void.
  "expense",
  "expenseCategory",
  "staffMember",
  "attendanceSession",
  "attendanceMark",
  "attendanceRequest",
  "salaryPayment",
  "inventoryItem",
  "purchaseInvoice",
  "stockBatch",
  "archiveDevice",
  "archiveEntry",
  "branchRequest",
  "doctorLimitRequest",
  "operatorMessage",
  "subscriptionPassReport",
  "supportSession",
  "teamThread",
  "membership",
  "patient",
  "policy",
  "procedure",
  // Charts D2: one item of a patient's dental treatment plan.
  "dentalPlanItem",
  // A doctor's own copy of a specialty's fields (release F2).
  "sectionTemplate",
  "service",
  "transfer",
  "visit",
  "whatsappConnection",
  // CHARTS-DESIGN §11: a patient's pregnancy (an episode) in the pregnancy record.
  "pregnancy",
  // CHARTS-DESIGN §13.6: a clinic's diet template; a private one answers as missing to everyone but its author.
  "dietTemplate",
] as const;

export type ResourceName = (typeof RESOURCE_NAMES)[number];

/**
 * Every refusal code the API can return.
 *
 * Adding one is not a breaking change; renaming one is, because the client switches on it. The
 * conformance spec fails the build when a code added here has no Arabic entry on the client.
 */
export const REFUSAL_CODES = [
  // ---- booking and the slot engine -------------------------------------------------------
  "SLOT_TAKEN",
  "CONTENDED",
  "INVALID_TOKEN",
  "EXPIRED_TOKEN",
  "OUTSIDE_HORIZON",
  "RANGE_TOO_LONG",
  // ---- the appointment state machine -----------------------------------------------------
  "ILLEGAL_TRANSITION",
  "TERMINAL_STATUS",
  "GRACE_PERIOD_NOT_ELAPSED",
  "REASON_REQUIRED",
  "QUEUE_MOVED_ON",
  "MISSING_CONTEXT",
  // ---- things that were not there --------------------------------------------------------
  "NOT_FOUND",
  "NO_VISIT_YET",
  // The caller saved against a revision the row no longer has: someone else saved first (Q7).
  "STALE_REVISION",
  // The visit is finished. Different action from STALE_REVISION: amend it, do not save into it.
  "ALREADY_COMPLETED",
  // An amendment was sent to a visit still in draft. Different action: just save it.
  "NOT_COMPLETED",
  "NO_CONTACT_RECORD",
  // ---- permission and care relationship --------------------------------------------------
  "NOT_A_DOCTOR",
  // F4's correction screen (ruled 2026-11-10): only the doctor who wrote a visit corrects it. Different action: ask that doctor.
  "NOT_YOUR_VISIT",
  "NOT_PERMITTED",
  "NOT_PRESENT",
  "SCOPE_TOO_NARROW",
  // The write belongs to one branch and none was named. Different action: choose the branch.
  "BRANCH_REQUIRED",
  // ---- attachments -----------------------------------------------------------------------
  // No file part at all, as opposed to EMPTY_FILE which is a file of zero bytes. Different
  // action: attach one.
  "NO_FILE_UPLOADED",
  "EMPTY_FILE",
  "TOO_LARGE",
  "UNSUPPORTED_TYPE",
  "HEIC_NOT_CONVERTED",
  "TYPE_MISMATCH",
  // G2b: a team message already carries its three files. Different action: send the rest with another message.
  "TOO_MANY_ATTACHMENTS",
  "VISIT_MISMATCH",
  // ---- transfers -------------------------------------------------------------------------
  "ALREADY_OPEN",
  // Two patients are already linked as kin (Q30). Different action: remove the link or pick another.
  "ALREADY_LINKED",
  // ---- the clinic's bot credential -------------------------------------------------------
  // One live credential per clinic: the next action is to revoke the one that exists.
  "ALREADY_ISSUED",
  // A wrong secret, a revoked credential and an id that never existed, deliberately as one code:
  // which of the three it was is not the caller's business, and a code says so without a sentence.
  "INVALID_CREDENTIAL",
  // One code for every way a transfer request is no longer answerable, with `status` saying which:
  // ACCEPTED and REJECTED were answered by a person, LAPSED closed itself when the appointment
  // ended. Ruled 2026-09-07, folding in the former NO_LONGER_OPEN.
  //
  // The two codes asked the reader for the same next action -- look at the request again, it is
  // settled -- and by the ruling that governs NOT_FOUND's `resource` param, only a sentence that
  // asks for something *different* earns its own code. The distinction they carried is not lost:
  // it was already in `params.status` on both branches before this merge, and the client renders
  // it, so the sentence still says whether the answer was yes, no, or nobody's.
  "ALREADY_DECIDED",
  "SAME_DOCTOR",
  // ---- clinic management -----------------------------------------------------------------
  "ALREADY_A_DOCTOR",
  // Release D: a doctor record attaches to a doctor, an admin or the owner, never to reception. The action: pick someone else.
  "MEMBERSHIP_CANNOT_PRACTISE",
  // PR 10: that person already has a membership in this clinic. One role per clinic.
  "ALREADY_A_MEMBER",
  // A phone number that is not a phone number. Different action: correct it.
  "INVALID_PHONE",
  // The last active administrator cannot be suspended: nobody would be left to undo it.
  "LAST_ADMIN",
  // Different action from LAST_ADMIN: ask a colleague to do it, rather than appoint someone first.
  "SELF_SUSPEND",
  // That number is already somebody's login. Different action from INVALID_PHONE: it parses fine.
  "DUPLICATE_PHONE",
  // Another patient at this clinic already has that national ID. Different action from
  // DUPLICATE_PHONE: open the existing patient instead of registering a second one.
  "DUPLICATE_NATIONAL_ID",
  // G3: the bot's account signs in with its credentials, has no password, and is not renamed or re-roled on the users screen.
  "NOT_EDITABLE_HERE",
  // The slot has already happened. Different action from EXPIRED_TOKEN: no fresh offer would help.
  "PAST_SLOT",
  // Who owns a clinic is not a users-list decision. Transferring ownership needs its own screen.
  "OWNER_ROLE_FIXED",
  // The other half of SELF_SUSPEND: ask a colleague, rather than correct anything.
  "SELF_ROLE_CHANGE",
  // That phone is also the person's login at another clinic (ACCOUNTS-DESIGN rule 5). Different action from DUPLICATE_PHONE: the person changes it.
  "PHONE_SHARED",
  // Human support on WhatsApp has to be an active receptionist; the action is to pick one.
  "NOT_A_RECEPTIONIST",
  "OVERLAPPING_TEMPLATE",
  "INVALID_WINDOW",
  "DUPLICATE_POLICY",
  "DUPLICATE_COMPANY",
  "SPLIT_EXCEEDS_CHARGE",
  "DISCOUNT_ABOVE_CEILING",
  "ALREADY_SETTLED",
  // R1 and R2: both are per-doctor settings an admin turns on, so the next action is to ask an
  // admin -- not the same as SCOPE_TOO_NARROW, which is about a role rather than a person.
  // PR 10: a temporary password is outstanding. Different action from every other refusal here:
  // set a new password, and nothing else will work until you do.
  "PASSWORD_CHANGE_REQUIRED",
  "PRICE_ADJUSTMENT_NOT_ALLOWED",
  // Allowed to adjust, but not by that much. Different action from the one above: adjust by less.
  "PRICE_ADJUSTMENT_ABOVE_CAP",
  "VISIT_TOTAL_BELOW_ZERO",
  // An expense dated after the clinic's own today (QA 2026-11-28 P6): `at` is that today; date it on or before.
  "EXPENSE_DATE_IN_FUTURE",
  // A prescription line without its dose, frequency or duration and their units (QA 2026-11-28 B4): complete that line.
  "PRESCRIPTION_DOSE_REQUIRED",
  "COLLECTION_NOT_ALLOWED",
  // Taking more than is owed. Different action from every other money refusal: collect less.
  // Reachable again from 2026-09-14 (R-A), which reversed ruling 5's desk half — and now from the
  // apply-credit route too, since credit spent past a bill drives the same balance below zero.
  "PAYMENT_EXCEEDS_BALANCE",
  // ---- clinic credit, ruling 5 -------------------------------------------------------------
  // Spending more credit than the patient has. `limit` is the balance, `actual` what was asked.
  "INSUFFICIENT_CREDIT",
  // A refund with no stated reason is the row somebody has to explain a year later.
  "REFUND_REASON_REQUIRED",
  // Zero is not a movement. Money is integer minor units and a movement of nothing is not one.
  "AMOUNT_NOT_POSITIVE",
  // ---- reports, Phase 5 PR 14 --------------------------------------------------------------
  // A day or a month that is neither. Different action from a malformed request: ask for a real
  // period, rather than a shape the server never offered.
  "INVALID_PERIOD",
  // ---- the platform console, pilot-readiness 0b-0g --------------------------------------------
  // That short name is already a clinic's. Different action from DUPLICATE_PHONE: choose another.
  "SLUG_TAKEN",
  // Suspending a suspended clinic, or reactivating a live one. Nothing to do rather than refused.
  "ALREADY_IN_THAT_STATE",
  // EXPENSES-DESIGN §2: an expense voided twice. Nothing to do.
  "EXPENSE_ALREADY_VOIDED",
  // A salary or purchase row voided from the ledger. Different action: reverse the payment or void the invoice in its module.
  "EXPENSE_VOIDED_BY_ITS_MODULE",
  // ATTENDANCE-DESIGN §5: the person's month is paid and locked. Different action: the owner voids the payment.
  "MONTH_LOCKED",
  // ATTENDANCE-DESIGN v2 §2: the staff link is unknown or was re-issued. Different action: ask the admin for the new link.
  "STAFF_LINK_INVALID",
  // §2: the link is bound to another device. Different action: ask the admin to re-issue it.
  "STAFF_LINK_OTHER_DEVICE",
  // §3: the consent screen comes first. Different action: agree to it.
  "CONSENT_REQUIRED",
  // §3: the face photo comes before the first press. Different action: take it.
  "ENROLMENT_REQUIRED",
  // §3, each a refused press with its exact reason. `actual` on PRESS_OUTSIDE_RADIUS is the distance in metres.
  "PRESS_LOCATION_REFUSED",
  "PRESS_LOCATION_UNAVAILABLE",
  "PRESS_LOCATION_INACCURATE",
  "PRESS_OUTSIDE_RADIUS",
  "PRESS_NO_POINT",
  "PRESS_CAMERA_REFUSED",
  "PRESS_NO_FACE",
  // §5, §9 Q5: only the owner reopens a paid month.
  "OWNER_ONLY",
  // INVENTORY-DESIGN §2: the barcode is already another item's in this clinic. Different action: open that item.
  "BARCODE_TAKEN",
  // §4, §9 Q5: a batch of this invoice has been used, so it is not voided. Different action: correct it by adjustments.
  "INVOICE_ALREADY_USED",
  // §6: an adjustment would take a batch below zero. Different action: a smaller quantity, or another batch.
  "ADJUSTMENT_EXCEEDS_BATCH",
  // LOCAL-ARCHIVE-DESIGN §4: this patient already has this study, by its SHA-256. Different action: open the one already saved.
  "ARCHIVE_STUDY_EXISTS",
  // §3: this browser already holds studies under another device, so it cannot take over an older one. Different action: none here.
  "ARCHIVE_DEVICE_IN_USE",
  // §3: the folder's studies were recorded on more than one device. Different action: re-choose each device's own folder.
  "ARCHIVE_SEVERAL_DEVICES",
  // EXPENSES-DESIGN §7.7: the clinic already has a category of that name. Different action: choose another, or reactivate it.
  "CATEGORY_NAME_TAKEN",
  // A built-in category cannot be switched off. Nothing to do.
  "CATEGORY_BUILT_IN",
  // An expense recorded into a category switched off. Different action: reactivate it, or choose another.
  "CATEGORY_INACTIVE",
  // Support access switched on with no current contract naming support as a data processor. Different action: record one.
  "DATA_PROCESSOR_CLAUSE_REQUIRED",
  // ---- branches managed by the clinic admin, step 8 ------------------------------------------------
  // A branch past the operator's max_branches. Different action: ask the operator to raise the limit.
  "BRANCH_LIMIT_REACHED",
  // G1a: an active doctor past the operator's max_doctors. Different action: ask the operator to raise the limit.
  "DOCTOR_LIMIT_REACHED",
  // Suspension refused while live bookings are ahead in the branch. Different action: move them first, from the book.
  "BRANCH_HAS_FUTURE_BOOKINGS",
  // A receipt or invoice prefix another branch of the clinic already uses. Different action: choose another.
  "PREFIX_TAKEN",
  // A prefix whose numbers have been issued cannot change (§3). Different action: none; it stays.
  "PREFIX_FIXED",
  // The clinic's only active branch cannot be suspended. Different action: none; a clinic keeps one.
  "LAST_ACTIVE_BRANCH",
  // Step 8 B: revoking the credential the WhatsApp connection signs in with. Different action: reissue, which re-keys both.
  "CREDENTIAL_IN_USE",
  // "Allow changes" on a support session asked by anyone but the admin who approved it. Different action: ask that admin.
  "NOT_THE_APPROVER",
  // A support session that has not been allowed changes, asked to write. Different action: ask the approving admin to allow them.
  "SUPPORT_READ_ONLY",
  // A record not in the selected branch but in another the caller may select (§5). Different action: switch branch.
  // Anyone who may not select that branch gets the plain NOT_FOUND, which confirms nothing.
  "RECORD_IN_OTHER_BRANCH",
  // Release F2: a default specialty field, `name` its key, sent changed or left out. Different action: hide it, or add an own field.
  "DEFAULT_FIELD_FIXED",
  // Release F2, ruled 2026-11-03: a doctor's own field label holds only Latin letters, digits and spaces, since charting is English.
  "LABEL_NOT_LATIN",
  // Release F3: a value for a field the section's own snapshot does not show, `name` its key. Different action: reload to see its fields.
  "UNKNOWN_SECTION_FIELD",
  // Release F3: a value of the wrong kind for its field (not a number, not one of the choices, not a date), `name` its key.
  "SECTION_VALUE_INVALID",
  // Charts D2: a plan item for a tooth outside the dentition this visit's chart shows, `name` the tooth. Action: switch dentition first.
  "TOOTH_NOT_IN_DENTITION",
  // Charts D2: a plan item on a visit with no dental chart. Action: plan from a dental visit.
  "NO_DENTAL_CHART",
  // Charts D2: done, cancel or re-price on an item that is no longer planned, `status` what it is now. Action: reload the plan.
  "PLAN_ITEM_MOVED_ON",
  // Charts D2: undoing "done" anywhere but on the open visit it was done on. Action: none on this visit.
  "PLAN_ITEM_NOT_REVERSIBLE",
  // Charts D2: removing a procedure line a plan item's "done" wrote. Action: undo "done" on the plan instead.
  "PROCEDURE_FROM_PLAN",
  // Charts V: a vaccination row for a dose that is neither in the schedule nor an optional row. Action: reload the record.
  "UNKNOWN_VACCINE_DOSE",
  // Charts V: an optional "other" vaccine saved without its name. Action: write the name.
  "VACCINE_NAME_REQUIRED",
  // Charts V: a dose marked given without the date it was given. Action: enter the date.
  "GIVEN_DATE_REQUIRED",
  // Charts V Q5: a dose already saved is saved again (a correction) without saying why. Action: write the reason.
  "CORRECTION_REASON_REQUIRED",
  // SCHEDULE-DESIGN: the chatbot or web chat books past a service's daily cap (`name` the service, `at` the date, `limit` the cap).
  // Action: another day; the chatbot offers the next days with room. The desk is never refused (its booking waits for the doctor).
  "SERVICE_DAY_CAP_REACHED",
  // Ruled 2026-11-19: a booking or slot request for a service the doctor does not offer. Action: choose one of the doctor's services.
  "SERVICE_NOT_OFFERED_BY_DOCTOR",
  // SCHEDULE-DESIGN Q6: approve or decline by anyone but the appointment's own doctor. Action: ask that doctor.
  "NOT_APPOINTMENT_DOCTOR",
  // SCHEDULE-DESIGN: approve or decline a booking no longer waiting (approved, declined, cancelled, or its visit started). Action: reload.
  "BOOKING_NOT_PENDING",
  // SCHEDULE-DESIGN Q8: a day off declared for a date before the clinic's today. Action: pick today or later.
  "DAY_OFF_IN_PAST",
  // CHARTS-DESIGN §11: a second pregnancy opened while one is open. Action: close the open one first.
  "PREGNANCY_ALREADY_OPEN",
  // CHARTS-DESIGN §11.0 (2026-11-18): a specialty record outside the caller's assigned specialties. Action: none; the record's specialty owns it.
  "RECORD_NOT_YOUR_SPECIALTY",
  // CHARTS-DESIGN §17.2: a sheet sent to a patient with no WhatsApp consent on file. Action: record consent first, or print it.
  "SHEET_SEND_NO_CONSENT",
  // CHARTS-DESIGN §17.2: a sheet with nothing on it, the emptiness that prints nothing. Action: fill the record first.
  "SHEET_EMPTY",
  // Ruled 2026-11-18: revoking WhatsApp consent on a patient who has none on file. Action: none; nothing is sent to them already.
  "WHATSAPP_CONSENT_NOT_GIVEN",
  // CHARTS-DESIGN §13.6: archiving another doctor's diet template (an edit saves the caller's own copy instead). Action: none.
  "DIET_TEMPLATE_NOT_YOURS",
  // CHARTS-DESIGN §11.1: a new antenatal row on a closed pregnancy. Action: none; correct the outcome if it was closed by mistake.
  "PREGNANCY_CLOSED",
  // CHARTS-DESIGN Q2: a new record row with no visit of the caller's in progress for this patient. Action: add it from the visit.
  "VISIT_NOT_IN_PROGRESS",
  // CHARTS-DESIGN §12 (2026-11-18): a number outside its accepted range or step, `field` naming it; the client says the range. Action: correct it.
  "FIELD_OUT_OF_RANGE",
  // A field the DTO refused, with `field` saying which. Added 2026-09-15 after the founder read
  // "a system error occurred" for a typing mistake: a ValidationPipe rejection carries no code, and
  // a client that has no code renders its generic apology — which blames the server for the user.
  "INVALID_FIELD",
  // ---- the platform back-office, 2026-09-15 ---------------------------------------------------
  // Only the operator OWNER seats operators. Different action from NOT_PERMITTED: ask the owner.
  "NOT_OPERATOR_OWNER",
  // The operator has no confirmed authenticator yet. The action is to enrol, and nothing else works.
  "TOTP_ENROLMENT_REQUIRED",
  // A six-digit code that is not the current one. Different action: read the app again.
  "TOTP_INVALID",
  // An authenticator is already confirmed for this account; re-enrolling would lock the old one out.
  "TOTP_ALREADY_ENROLLED",
  // Replacing the authenticator is only for a session a recovery code opened. An operator who still
  // has their authenticator wants `recovery-codes/regenerate`, which demands it and keeps the secret.
  "NOT_RECOVERY_SESSION",
  // A contract whose end is not after its start, or a renewal before the contract begins.
  "INVALID_DATE_RANGE",
  // From #204: a subscription day before today in the clinic's own zone. Different action from INVALID_DATE_RANGE: pick a later day.
  "DATE_IN_PAST",
  // From #204: a renewal that would leave days uncovered after a running subscription. The action: start it the day after.
  "SUBSCRIPTION_GAP",
  // From #204: reactivating a clinic whose last paid day has passed; the next expiry pass would undo it. The action: renew it.
  "SUBSCRIPTION_EXPIRED",
  // A discount outside 0-100, or an agreed price below zero. Different action: correct the number.
  "INVALID_AMOUNT",
  // A clinic already has a client file. It is edited, not created twice.
  "CLIENT_FILE_EXISTS",
  // OFFLINE-ASSESSMENT §6: a resent write whose first attempt is still running; the client waits and resends. Developer-facing.
  "IDEMPOTENT_IN_PROGRESS",
  // The same Idempotency-Key on a different request, or a key that is not a UUID: a client bug. Developer-facing.
  "IDEMPOTENCY_KEY_REUSED",
  "IDEMPOTENCY_KEY_INVALID",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

/**
 * The body every refused request returns. **No `message` field, deliberately.**
 *
 * Nest's exception filter would add one from the status text if the body were a bare string, which
 * is why every controller passes this object: an English sentence appearing on the wire is the
 * thing the ruling removes, and the easiest way for one to come back is a shortcut here.
 */
export interface RefusalBody {
  code: RefusalCode;
  params: RefusalParams;
}

export const refusal = (code: RefusalCode, params: RefusalParams = {}): RefusalBody => ({
  code,
  params,
});

/**
 * Codes that describe a programming error rather than something a user did.
 *
 * Ruled: these never get a specific sentence. The client renders one generic apology for all of
 * them and logs the code, because "MARK_NO_SHOW needs now, scheduledStart and noShowGraceMinutes"
 * is a message for whoever wrote the caller, and translating it into Arabic would dress a bug up as
 * a decision the user could act on.
 */
export const DEVELOPER_FACING: readonly RefusalCode[] = [
  "MISSING_CONTEXT",
  "ILLEGAL_TRANSITION",
  "TERMINAL_STATUS",
  "IDEMPOTENT_IN_PROGRESS",
  "IDEMPOTENCY_KEY_REUSED",
  "IDEMPOTENCY_KEY_INVALID",
];
