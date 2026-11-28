# Refusal codes — the source of truth

Ruled 2026-09-06. **The API returns `{ code, params }` and no human sentence. The client owns every
word a user reads.**

- The codes live in `apps/api/src/common/refusals.ts`; this document is their human-readable face.
- The Arabic and English live in `apps/web/src/i18n/strings.ts` under `refusal.*` and `resource.*`,
  rendered by `apps/web/src/i18n/refusals.ts`.
- `apps/api/test/unit/refusal-codes-conformance.spec.ts` fails the build when a code here has no
  Arabic, when a string exists for a code the API cannot return, and when a controller puts an
  English sentence on the wire.

## The three rules

**1. A code names what the user should DO next, not the noun that was missing.** `NOT_FOUND` is one
code carrying a `resource` param, because "no such appointment" and "no such doctor" ask for the
same next action — look again at what you clicked. A sentence earns its own code only when it asks
for something *different*: `NO_VISIT_YET` means wait, `NO_CONTACT_RECORD` means go and add contact
details, `SCOPE_TOO_NARROW` means ask an administrator.

**2. `params` carries values, never prose.** Numbers, dates, ids, enum members. A phrase cannot be
re-ordered for another language's grammar, and Arabic re-orders a great deal.

**3. Renaming a code is a breaking change; adding one is not.** The client switches on it.

## The codes

`params` lists what a message may substitute. A code with no params has a fixed sentence.

### Booking and the slot engine

| Code | params | What it means | HTTP |
|---|---|---|---|
| `SLOT_TAKEN` | — | Someone booked it between the offer and the insert. Verified by the constraint, not guessed | 409 |
| `CONTENDED` | — | Three attempts all deadlocked. **Not** `SLOT_TAKEN`: nothing established that the slot is gone (D25) | 409 |
| `INVALID_TOKEN` | — | That slot was never offered by this clinic | 400 |
| `EXPIRED_TOKEN` | — | The slot list has expired; ask again | 400 |
| `PAST_SLOT` | — | That time has already passed. **Not** `EXPIRED_TOKEN`: no fresh offer would help | 422 |
| `OUTSIDE_HORIZON` | `limit`, `until` | Beyond the clinic's booking horizon | 400 |
| `RANGE_TOO_LONG` | `limit` | Availability asked for more days than the engine will answer | 400 |

### The appointment state machine

| Code | params | What it means | HTTP |
|---|---|---|---|
| `QUEUE_MOVED_ON` | `status`, `expected` | Someone else moved this appointment while you were looking at it | 409 |
| `GRACE_PERIOD_NOT_ELAPSED` | `at` | Too early to mark a no-show | 422 |
| `REASON_REQUIRED` | — | Cancelling, or requesting a transfer, needs a reason in writing | 400 |
| `ILLEGAL_TRANSITION` | `event`, `status`, `legalFrom` | **Developer-facing.** A caller asked for an edge the state machine does not have | 422 |
| `TERMINAL_STATUS` | `status` | **Developer-facing.** Nothing moves an appointment out of a terminal status | 422 |
| `MISSING_CONTEXT` | — | **Developer-facing.** A transition was called without the facts it needs | 500 |

**The three developer-facing codes render one generic apology**, by ruling: translating *"MARK_NO_SHOW
needs now, scheduledStart and noShowGraceMinutes"* into Arabic would dress a bug up as a decision
somebody at the desk could act on. The code goes to the console; the user gets `refusal.INTERNAL`.

### Things that were not there

| Code | params | What it means | HTTP |
|---|---|---|---|
| `NOT_FOUND` | `resource` | No such thing in this clinic. **404, never 403** — a cross-tenant id must not be confirmed to exist | 404 |
| `NO_VISIT_YET` | — | The appointment exists; no visit has been recorded against it. Different action: wait | 404 |
| `NO_CONTACT_RECORD` | — | No household to attach a policy to. Different action: add contact details first | 422 |

`resource` is one of: `appointment`, `attachment`, `branch`, `branchRequest`, `botCredential`, `charge`, `clinic`, `complaint`, `doctorLimitRequest`,
`coverage`, `doctor`, `exception`, `insuranceCompany`, `membership`, `operatorMessage`, `subscriptionPassReport`, `patient`, `policy`, `supportSession`, `teamThread`,
`procedure`, `dentalPlanItem`, `sectionTemplate`, `service`, `transfer`, `visit`, `whatsappConnection`, `pregnancy`, `dietTemplate`,
`expense`, `expenseCategory`, `staffMember`, `attendanceSession`, `attendanceMark`, `attendanceRequest`, `salaryPayment`, `inventoryItem`, `purchaseInvoice`, `stockBatch`, `archiveDevice`, `archiveEntry`.
An unknown value renders a generic
noun rather than leaving a hole in the sentence.

### The visit record

| Code | params | What it means | HTTP |
|---|---|---|---|
| `STALE_REVISION` | `revision` | The autosave carried a revision the row no longer has — someone saved first (Q7). `revision` is what the row now holds, so the client refetches once rather than twice | 409 |
| `ALREADY_COMPLETED` | — | The visit is finished. Different action from `STALE_REVISION`: amend it with a reason, do not save into it | 409 |
| `NOT_COMPLETED` | — | An amendment was sent to a visit still in draft. Different action: just save it | 409 |

### Kinship

| Code | params | What it means | HTTP |
|---|---|---|---|
| `ALREADY_LINKED` | — | These two patients are already linked as kin (Q30). Different action: remove the link, or pick another patient | 409 |

### The clinic's bot credential

| Code | params | What it means | HTTP |
|---|---|---|---|
| `ALREADY_ISSUED` | — | This clinic already has a live bot credential, and it may hold only one. Different action: revoke the one that exists, then issue | 409 |
| `INVALID_CREDENTIAL` | `resource` | What `POST /bot/auth/token` answers to a wrong secret, a revoked credential and an id that never existed alike — which of the three it was is not the caller's business | 401 |

### Permission and the care relationship

| Code | params | What it means | HTTP |
|---|---|---|---|
| `NOT_A_DOCTOR` | — | Clinical content and attachments are doctor-only (CLAUDE.md) | 403 |
| `NOT_YOUR_VISIT` | — | A completed visit is corrected only by the doctor who wrote it (F4's correction screen, ruled 2026-11-10; both amend routes, ruled 2026-11-11) | 403 |
| `NOT_PERMITTED` | — | This patient is not in your care | 403 |
| `NOT_PRESENT` | — | The full record opens while the patient is with you, or under an accepted transfer (D24) | 403 |
| `SCOPE_TOO_NARROW` | — | A clinic-wide action attempted with doctor-scoped permission, or across branches the caller's scope does not cover. Different action: ask an admin | 403 |
| `BRANCH_REQUIRED` | — | The write belongs to one branch and none was named, in a clinic with more than one. Different action: choose the branch | 400 |

### Attachments

| Code | params | What it means | HTTP |
|---|---|---|---|
| `EMPTY_FILE` | — | Zero bytes | 400 |
| `TOO_LARGE` | `limit`, `actual` | Over the size limit | 413 |
| `UNSUPPORTED_TYPE` | — | Not an accepted image or PDF | 415 |
| `HEIC_NOT_CONVERTED` | — | An iPhone photograph that reached the API unconverted | 415 |
| `TYPE_MISMATCH` | `claimed`, `detected` | The declared type and the magic bytes disagree | 415 |
| `TOO_MANY_ATTACHMENTS` | `limit` | A NOMED team message already carries its files (three, G2b). Different action: send the rest with another message | 422 |
| `VISIT_MISMATCH` | — | That visit belongs to a different patient | 422 |

### Transfers

| Code | params | What it means | HTTP |
|---|---|---|---|
| `ALREADY_OPEN` | — | This patient already has a request waiting for an answer | 409 |
| `ALREADY_DECIDED` | `status` | The request is settled. `status` says how: `ACCEPTED` or `REJECTED` by a person, `LAPSED` when the appointment ended under it | 409 |
| `SAME_DOCTOR` | — | That is the doctor the patient is already with | 422 |

**`ALREADY_DECIDED` is the only code a settled request returns, and `params.status` is not
decoration.** It absorbed `NO_LONGER_OPEN` on 2026-09-07, and with it the entire distinction
between "somebody answered before you" and "nobody could answer, because the appointment ended".
A caller that drops the param collapses three different sentences into one vague one, which is why
`transfer-state.spec.ts` asserts the three statuses stay distinguishable rather than only asserting
the code.

### Clinic management

| Code | params | What it means | HTTP |
|---|---|---|---|
| `ALREADY_A_DOCTOR` | — | That membership already has a doctor record | 422 |
| `MEMBERSHIP_CANNOT_PRACTISE` | — | A doctor record attaches to a doctor, an admin or the owner, never to reception or the bot (release D, 2026-11-02). The database refuses it too | 422 |
| `ALREADY_A_MEMBER` | `name` | That person already has an account in this clinic — one role per clinic | 409 |
| `INVALID_PHONE` | — | Not a phone number this can parse. Correct it | 400 |
| `LAST_ADMIN` | — | The last active administrator cannot be suspended; nobody would be left to undo it | 422 |
| `SELF_SUSPEND` | — | You cannot suspend your own membership — you would be locked out of undoing it | 422 |
| `INSUFFICIENT_CREDIT` | `limit`, `actual` | More credit than the patient has. `limit` is the balance | 422 |
| `REFUND_REASON_REQUIRED` | — | A refund is given on request **with a reason**; the reason is not optional | 400 |
| `AMOUNT_NOT_POSITIVE` | — | Zero is not a movement. Money is integer minor units | 400 |
| `INVALID_PERIOD` | — | A report period that is neither a day nor a month. Ask for a real one | 422 |
| `SLUG_TAKEN` | `name` | That short name is already a clinic's. Choose another | 400 |
| `ALREADY_IN_THAT_STATE` | `status` | Suspending a suspended clinic, or reactivating a live one | 422 |
| `EXPENSE_ALREADY_VOIDED` | — | The expense is already voided (EXPENSES-DESIGN §2). Nothing to do | 409 |
| `MONTH_LOCKED` | — | The person's month is paid and locked (ATTENDANCE-DESIGN §5). The owner voids the payment to reopen it | 409 |
| `STAFF_LINK_INVALID` | — | The staff link is unknown or was re-issued (ATTENDANCE-DESIGN v2 §2). Ask the admin for the new link | 404 |
| `STAFF_LINK_OTHER_DEVICE` | — | The link is bound to another device (§2). Ask the admin to re-issue it | 403 |
| `CONSENT_REQUIRED` | — | The consent screen comes before anything else (§3) | 409 |
| `ENROLMENT_REQUIRED` | — | The face photo comes before the first press (§3) | 409 |
| `PRESS_LOCATION_REFUSED` | — | A press with location permission refused (§3). Allow the location and retry | 422 |
| `PRESS_LOCATION_UNAVAILABLE` | — | A press with no position from the device (§3) | 422 |
| `PRESS_LOCATION_INACCURATE` | — | A press whose position is less accurate than the radius (§10.5) | 422 |
| `PRESS_OUTSIDE_RADIUS` | `actual` | A press outside the branch's radius; `actual` is the distance in metres (§3) | 422 |
| `PRESS_NO_POINT` | — | The branch has no attendance point (§10.5). The admin sets one | 422 |
| `PRESS_CAMERA_REFUSED` | — | A press with camera permission refused (§3) | 422 |
| `PRESS_NO_FACE` | — | A press whose selfie shows no face (§3) | 422 |
| `BARCODE_TAKEN` | — | The barcode is already another item's in this clinic (INVENTORY-DESIGN §2). Open that item instead | 409 |
| `INVOICE_ALREADY_USED` | — | A batch of this invoice has been used, so it is not voided (§4, §9 Q5). Correct it by adjustments | 409 |
| `ADJUSTMENT_EXCEEDS_BATCH` | — | The adjustment would take the batch below zero (§6). A smaller quantity, or another batch | 422 |
| `ARCHIVE_STUDY_EXISTS` | — | This patient already has this study, by its SHA-256 (LOCAL-ARCHIVE-DESIGN §4). Open the one already saved | 409 |
| `ARCHIVE_DEVICE_IN_USE` | — | This browser already holds studies under another device, so it cannot take over an older one (§3) | 409 |
| `ARCHIVE_SEVERAL_DEVICES` | — | The chosen folder's studies were recorded on more than one device (§3). Re-choose each device's own folder | 409 |
| `OWNER_ONLY` | — | Only the owner does this: reopening a paid month (§9 Q5), revoking an admin's salary payment (§7) | 403 |
| `CATEGORY_NAME_TAKEN` | `name` | The clinic already has an expense category of that name (§7.7). Choose another, or reactivate it | 409 |
| `CATEGORY_BUILT_IN` | — | A built-in expense category cannot be switched off | 409 |
| `CATEGORY_INACTIVE` | — | An expense recorded into a category switched off. Reactivate it, or choose another | 422 |
| `EXPENSE_VOIDED_BY_ITS_MODULE` | — | A salary or purchase row is voided only through its module. Different action: reverse the payment, or void the invoice | 409 |
| `DATA_PROCESSOR_CLAUSE_REQUIRED` | — | Support access switched on with no current contract naming support as a data processor. Different action: record that contract | 422 |
| `BRANCH_LIMIT_REACHED` | `limit` | A branch past the operator's `max_branches` (step 8). Different action: request a higher limit | 422 |
| `DOCTOR_LIMIT_REACHED` | `limit` | An active doctor record past the operator's `max_doctors`, admin- and owner-doctors included (G1a). Different action: request a higher limit | 422 |
| `BRANCH_HAS_FUTURE_BOOKINGS` | `count`, `at` | Suspending a branch with live bookings ahead; `at` is the first. Different action: move them from the book first | 409 |
| `PREFIX_TAKEN` | — | A receipt or invoice prefix another branch of the clinic uses. Different action: choose another | 409 |
| `PREFIX_FIXED` | — | Changing a prefix whose numbers have been issued (§3). Nothing to do: it stays | 409 |
| `LAST_ACTIVE_BRANCH` | — | Suspending the clinic's only active branch. Nothing to do: a clinic keeps one | 422 |
| `CREDENTIAL_IN_USE` | `resource` | Revoking the bot credential the WhatsApp connection signs in with. Different action: reissue, which re-keys both | 409 |
| `RECORD_IN_OTHER_BRANCH` | `resource`, `branchId` | A record not in the selected branch but in another the caller may select (BRANCHES-DESIGN §5). The screen offers the switch. To anyone who may not select that branch, the plain `NOT_FOUND`, which confirms nothing | 404 |
| `DEFAULT_FIELD_FIXED` | `name` | A doctor's edit to their own specialty fields that renames, changes or leaves out a default field, `name` its key (TEMPLATES-DESIGN §5). Different action: hide it, or add a field of their own | 422 |
| `LABEL_NOT_LATIN` | — | A doctor's own field label with anything but Latin letters, digits and spaces (ruled 2026-11-03: charting is English, TEMPLATES-DESIGN §1). Refused at the DTO. Different action: retype it in English | 400 |
| `SUPPORT_READ_ONLY` | — | A write under a support session the approving admin has not allowed changes on, refused by the request check and again by the database. Different action: ask that admin | 403 |
| `NOT_THE_APPROVER` | — | "Allow changes" on a support session asked by anyone but the admin who approved it, the support token included. Different action: ask that admin | 422 |
| `UNKNOWN_SECTION_FIELD` | `name` | A specialty section's value for a field its own snapshot does not show, `name` its key (TEMPLATES-DESIGN §6, F3): a template edited after the section opened cannot add a field to it | 422 |
| `SECTION_VALUE_INVALID` | `name` | A specialty section's value of the wrong kind for its field — not a number within its range, not one of its choices, not a date, or too long — `name` its key (F3) | 422 |
| `TOOTH_NOT_IN_DENTITION` | `name` | A dental plan item for a tooth outside the dentition this visit's chart shows, `name` the tooth (CHARTS-DESIGN D2). Action: change the chart's dentition first | 422 |
| `NO_DENTAL_CHART` | — | A dental plan item planned on a visit with no dental chart (D2). Action: plan from a dental visit | 409 |
| `PLAN_ITEM_MOVED_ON` | `status` | Done, cancel or re-price on a plan item that is no longer planned, `status` what it is now (D2). Action: reload the plan | 409 |
| `PLAN_ITEM_NOT_REVERSIBLE` | — | Undoing "done" anywhere but on the open visit where it was done (D2) | 409 |
| `PROCEDURE_FROM_PLAN` | — | Removing a procedure line that a dental plan item's "done" wrote (D2). Action: undo "done" on the plan | 409 |
| `UNKNOWN_VACCINE_DOSE` | — | A vaccination row for a dose that is neither in the schedule nor an optional row (CHARTS-DESIGN V). Action: reload the record | 422 |
| `VACCINE_NAME_REQUIRED` | — | An optional "other" vaccine saved without its name (V) | 422 |
| `GIVEN_DATE_REQUIRED` | — | A dose marked given without the date it was given (V) | 422 |
| `CORRECTION_REASON_REQUIRED` | — | A saved entry of a clinical record (a vaccination dose, a pregnancy, an antenatal row) is saved again (a correction) without a reason (V Q5; CHARTS-DESIGN §11) | 422 |
| `SERVICE_DAY_CAP_REACHED` | `name`, `at`, `limit` | The chatbot or the web chat books a service past the doctor's daily cap for that day (SCHEDULE-DESIGN), `name` the service, `at` the date, `limit` the cap. The desk is never refused: its booking waits for the doctor. Action: another day | 409 |
| `SERVICE_NOT_OFFERED_BY_DOCTOR` | — | Slots or a booking asked for a service the doctor does not offer, at the desk, the chatbot or the web chat; a doctor with no services linked offers all (ruled 2026-11-19). Action: choose one of the doctor's services | 422 |
| `NOT_APPOINTMENT_DOCTOR` | — | Approving or declining a booking that waits for approval, by anyone but the appointment's own doctor (SCHEDULE-DESIGN Q6). Action: ask that doctor | 403 |
| `BOOKING_NOT_PENDING` | — | Approving or declining a booking that no longer waits: approved, declined, cancelled, or its visit already started (SCHEDULE-DESIGN). Action: reload | 409 |
| `DAY_OFF_IN_PAST` | `at` | «إجازة اليوم» for a date before the clinic's today, `at` that date (SCHEDULE-DESIGN Q8). Action: today or a later date | 422 |
| `PREGNANCY_ALREADY_OPEN` | — | A second pregnancy opened, or a closed one reopened, while another is open (CHARTS-DESIGN §11). Action: close the open one first | 422 |
| `RECORD_NOT_YOUR_SPECIALTY` | — | Reading or writing a specialty record outside the caller's assigned specialties, for any patient; an admin or owner counts only through their own doctor record; reception sees no record, vaccinations included (CHARTS-DESIGN §11.0, 2026-11-18). Replaces `PREGNANCY_NEEDS_FEMALE_PATIENT`: there is no patient rule | 403 |
| `SHEET_SEND_NO_CONSENT` | — | A sheet sent on WhatsApp to a patient with no WhatsApp consent on file (CHARTS-DESIGN §17.2); nothing is written | 422 |
| `DIET_TEMPLATE_NOT_YOURS` | — | Archiving a diet template its author did not write, unless an admin (CHARTS-DESIGN §13.6); an edit by them saves their own copy instead, and a private one answers 404 | 403 |
| `WHATSAPP_CONSENT_NOT_GIVEN` | — | Revoking WhatsApp consent on a patient's file when none is on file; nothing is written (desk consent, 2026-11-18) | 422 |
| `SHEET_EMPTY` | — | A sheet sent with nothing on it, the same emptiness that prints nothing (CHARTS-DESIGN §17.2) | 422 |
| `PREGNANCY_CLOSED` | — | A new antenatal row on a closed pregnancy (§11.1). Action: none; correct the outcome with a reason if it was closed by mistake | 422 |
| `VISIT_NOT_IN_PROGRESS` | — | A new record row with no visit of the caller's in progress for this patient (CHARTS-DESIGN Q2). Action: add it from the visit | 422 |
| `FIELD_OUT_OF_RANGE` | `fields` | Numbers outside their accepted range or step on a clinical record (the eye record, 2026-11-18), every one at once, each `field` or `eye.field` (`od.add`); the client shows each under its own input with its range («المسافة بين الحدقتين: من 40 إلى 80 مم»), never "the value was not accepted". Action: correct them | 422 |
| `INVALID_FIELD` | `field` | A field the DTO refused, with `field` saying which. Added 2026-09-15: a `ValidationPipe` rejection carries no code, and a client with no code renders its generic apology — so a mistyped short name reached the operator as "a system error occurred" | 400 |
| `NOT_OPERATOR_OWNER` | — | Seating an operator, changing a seat, or clearing a second factor. The platform OWNER alone. Different action from `NOT_PERMITTED`: ask the owner | 422 |
| `TOTP_ENROLMENT_REQUIRED` | — | The operator has no confirmed authenticator. The action is to enrol, and nothing else works until they do | 403 |
| `TOTP_INVALID` | — | Six digits that are not the current code. Different action: read the app again | 422 |
| `TOTP_ALREADY_ENROLLED` | — | An authenticator is confirmed already; re-enrolling would lock the old one out. It is reset, not replaced quietly | 422 |
| `NOT_RECOVERY_SESSION` | — | Replacing the authenticator is only for a session a recovery code opened. An operator who still has theirs wants `recovery-codes/regenerate`, which demands it | 403 |
| `INVALID_DATE_RANGE` | `field` | A contract that ends before it starts, or a date that is not one | 422 |
| `DATE_IN_PAST` | `field` | A subscription day before today in the clinic's own timezone (from #204) | 422 |
| `SUBSCRIPTION_EXPIRED` | — | Reactivating a clinic whose last paid day has passed; the expiry pass would suspend it again. Record a renewal, which reactivates it (from #204) | 422 |
| `SUBSCRIPTION_GAP` | `field` | A renewal that leaves days uncovered after a subscription still running; start it the day after the current last day (from #204) | 422 |
| `INVALID_AMOUNT` | `field` | A discount outside 0–100, or an agreed price below zero | 422 |
| `CLIENT_FILE_EXISTS` | — | A clinic has one client file. It is edited, not created twice | 422 |
| `IDEMPOTENT_IN_PROGRESS` | — | **Developer-facing.** A write resent after a dropped connection while its first attempt still runs; the client waits and resends (OFFLINE-ASSESSMENT §6) | 409 |
| `IDEMPOTENCY_KEY_REUSED` | — | **Developer-facing.** One `Idempotency-Key` sent with two different requests | 422 |
| `IDEMPOTENCY_KEY_INVALID` | — | **Developer-facing.** An `Idempotency-Key` that is not a UUID | 400 |
| `DUPLICATE_PHONE` | — | That number is already somebody's login. It parses; it is taken | 409 |
| `DUPLICATE_NATIONAL_ID` | — | Another patient at this clinic already has that national ID. Open that patient rather than registering a second | 409 |
| `NOT_EDITABLE_HERE` | `name` | The bot's account signs in with its credentials, has no password, and its name and role are not edited on the users screen (G3; a doctor's record was edited elsewhere until then) | 422 |
| `OWNER_ROLE_FIXED` | — | The owner's role is not changed from the users list; ownership transfer needs its own screen | 422 |
| `SELF_ROLE_CHANGE` | — | You cannot change your own role — you would lose the screen that undoes it | 422 |
| `NOT_A_RECEPTIONIST` | `name` | Human support on WhatsApp has to be an active receptionist — pick one | 422 |
| `PHONE_SHARED` | — | That person's phone is also their login at another clinic (or for the platform), so this clinic's admin does not change it (ACCOUNTS-DESIGN rule 5) | 422 |
| `PASSWORD_CHANGE_REQUIRED` | — | A temporary password is outstanding. Nothing else works until it is replaced | 403 |
| `OVERLAPPING_TEMPLATE` | — | The hours overlap something already saved for that doctor | 422 |
| `INVALID_WINDOW` | — | The end date is before the start date | 400 |
| `DUPLICATE_POLICY` | — | This patient is already on that policy | 409 |
| `DUPLICATE_COMPANY` | `name` | An insurance company with that name is already in this clinic’s registry | 409 |
| `SPLIT_EXCEEDS_CHARGE` | `limit`, `actual` | The payer share is more than the charge has left after its discount | 422 |
| `DISCOUNT_ABOVE_CEILING` | `limit`, `actual` | Only an owner or admin may discount more than the clinic’s ceiling | 403 |
| `ALREADY_SETTLED` | — | The charge is void or closed, so its split cannot move | 409 |
| `PRICE_ADJUSTMENT_NOT_ALLOWED` | — | This doctor is not set up to change a visit total; an admin turns it on (R1) | 403 |
| `PRICE_ADJUSTMENT_ABOVE_CAP` | `limit`, `actual` | Allowed to adjust, but not by that much. Different action: adjust by less | 403 |
| `PRESCRIPTION_DOSE_REQUIRED` | `line`, `fields` | A prescription line lacks its dose, frequency or duration, or a unit for one; `line` is 1-based and `fields` names which (QA 2026-11-28 B4) | 422 |
| `EXPENSE_DATE_IN_FUTURE` | `at` | An expense dated after the clinic's own today; `at` is that today (QA 2026-11-28 P6) | 422 |
| `VISIT_TOTAL_BELOW_ZERO` | `limit`, `actual` | The adjustment would take the visit total below zero; `limit` is the subtotal, the most it can be lowered by. Refused on saving the adjustment and again on ending the visit, when a procedure was lowered after it (QA 2026-11-28 B1) | 422 |
| `COLLECTION_NOT_ALLOWED` | — | This doctor is not set up to take payment; an admin turns it on (R2) | 403 |
| `PAYMENT_EXCEEDS_BALANCE` | `limit`, `actual` | More than the patient still owes. Collect the remaining balance or less | 422 |

---

## Migration status — complete, 2026-09-06

**Every controller returns `{ code, params }`.** The register that tracked nine controllers and 46
unmigrated sites is gone from `refusal-codes-conformance.spec.ts`, replaced by the assertion it was
counting down to: no controller sends an English sentence, and none throws a bare string either --
which Nest would turn into one.

The migration found more than the register counted. It scanned for `new …Exception(result.detail)`,
so it missed 16 bare-string literals in five controllers, two of which (`patients`, `services`) were
not in the register at all.

**One documented exception: `auth.controller.ts`.** Its five refusals -- *"Not authenticated."*,
*"Session is no longer valid. Please log in again."*, *"That workspace is not available for this
account."* -- are the only English left on the wire. They are listed in the spec as awaiting a
ruling rather than migrated: the 2026-09-06 ruling was about the refusal codes the *services*
return, auth has no service-layer refusal type at all, and the login screen already renders its own
Arabic for 401 and 429 rather than the server's words. Inventing three codes for it would be
guessing at a surface nobody ruled on.

### Codes added during the migration

| Code | Why it was not in the first list |
|---|---|
| `NO_FILE_UPLOADED` | A multipart request with no file part, as opposed to `EMPTY_FILE`'s zero bytes |

### Codes removed

| Code | Why |
|---|---|
| `ILLEGAL` | Flattened every state-machine refusal into one. The machine's own code is forwarded now |
| `UNKNOWN_DOCTOR`, `UNKNOWN_SERVICE`, `UNKNOWN_PATIENT`, `UNKNOWN_MEMBERSHIP` | All `NOT_FOUND` with a `resource` |
| `NO_LONGER_OPEN` | Folded into `ALREADY_DECIDED` with `status: "LAPSED"`, ruled 2026-09-07. Both asked the reader for the same next action, and both already carried `status` — so the second code was a distinction the param was already making |

### Statuses corrected

| Code | Was | Is | Why |
|---|---|---|---|
| `SCOPE_TOO_NARROW` | 404 | **403** | Ruled 2026-09-07. The 2026-09-06 migration changed what the wire carried and deliberately left every HTTP status alone, so this table's 403 described an intent the code had not yet caught up with. It is safe to be a 403 because the refusal names no record: it fires only on a clinic-wide closure attempted by a caller holding `own`, decided from the role before any row is read. Every *other* refusal in `SchedulesController` stays 404 for the usual reason — a 403 there would confirm a doctor row exists |
| `NOT_THE_RECEIVING_DOCTOR` | Declared in a union and never emitted. A caller who is not the receiving doctor gets `NOT_FOUND`, deliberately |
