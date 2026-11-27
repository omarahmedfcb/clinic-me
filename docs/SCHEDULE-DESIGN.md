# Schedule settings, daily caps per service, and the doctor's day off (founder's brief, 2026-11-16)

One PR, one preview, after T (#292) and the home timeline (#294), before the four specialty records. **Design first: §6 lists
the questions to rule before building.** Nothing here is built yet.

## 1. Scope, as briefed

1. The sidebar item «مواعيد الأطباء» becomes «إعدادات المواعيد» / "Schedule settings". Same route (`/schedules`), same
   capability (`doctorSchedules.manage`).
2. **Per-service daily caps.** For each doctor × weekday × service, an optional whole number (empty = no cap), edited on
   the weekly template beside the working hours. It counts that day's live bookings for that service: not cancelled, not
   no-show, pending ones included. It is independent of slot duration and of exceptions. Enforcement, by who books:
   - **The WhatsApp chatbot:** hard. It refuses with «اكتمل عدد {service} لهذا اليوم» and offers the next days with room.
   - **The doctor**, from their own screens: never limited.
   - **Reception**, once the cap is reached, may still book. The booking is created in a new state, «بانتظار موافقة
     الطبيب» (`PENDING_DOCTOR_APPROVAL`). It holds the slot like any booking and sends the patient no confirmation. The
     doctor sees it as a notice and a home tile, with approve and decline:
     - approve turns it into a normal booking and sends the usual WhatsApp confirmation;
     - decline notifies reception to tell the patient;
     - left unanswered, it stays pending, is shown to the doctor first thing on that day, and is never auto-cancelled.
   - **Walk-in check-in** past the cap follows the reception rule.
   - **Screens:** the booking dialog shows «باقي {n} من {cap}» per service and says plainly when a booking will be
     pending. The month book shades a day where every capped service is full. The queue and the day view show pending
     bookings distinctly and leave them out of arrival counts.
3. **«إجازة اليوم»** on schedule settings. One action:
   - blocks a doctor's whole day, using the existing BLOCKED exception;
   - for every live booking on that day, sends the patient a WhatsApp message offering to rebook. It uses an approved
     template if one already covers cancellation or rescheduling. Otherwise a new one is proposed in
     `whatsapp-templates.ts` and held until its env var is set, like `VACCINE_DUE`.

   It previews how many patients will be messaged and asks for confirmation. The block and each message are audited.

## 2. What exists, read from the code (2026-11-16)

- **The slot is held in the database by an exclusion constraint** whose predicate is `status NOT IN ('CANCELLED',
  'NO_SHOW')` (`20260821193441_constraints`, mirrored by `occupancy.ts`). A new `PENDING_DOCTOR_APPROVAL` status therefore
  holds its slot against every path, the chatbot included, with no change to the constraint.
- **One booking function, five callers.** `bookAppointment` (`appointments.service.ts`) is used by:
  - reception and the doctor, through `POST /appointments` from the booking dialog;
  - the external bot API (`bot.controller.ts`, source `WHATSAPP`);
  - the WhatsApp handoff (`whatsapp-handoff.ts`);
  - the public web chat at `/book` (`webchat-tools.ts`, source `ONLINE`).

  The doctor's follow-up booking from the visit is a second creation path (`follow-up-booking.ts`). The cap check
  therefore lives in two places.
- **`source` is client-declared** (`appointments.dto.ts` accepts `RECEPTION | DOCTOR | WALK_IN | WHATSAPP | ONLINE`). Who
  booked, for the cap rule, must therefore be the caller's role from the validated JWT (or the bot's machine identity),
  never the `source` field.
- **There is no walk-in path as such.** The web never sends `WALK_IN`. A walk-in today is reception booking a free slot
  for now and checking the patient in. "Walk-in check-in past the cap" is that booking.
- **Weekly templates are per branch and dated.** `schedule_templates` has one row per doctor × weekday × branch, with
  `valid_from`/`valid_to`, so a doctor can work the same weekday in two branches, and the pattern can change from a date.
  **Services are clinic-wide:** no table ties a service to a doctor.
- **No WhatsApp template covers a doctor's day off.** The registry holds two reminders, `appointment_auto_cancelled`
  (worded as "you did not confirm", which would be false here), the call-in, the documents link and `vaccine_due_reminder_v1`.
- **There is no booking-confirmation message to patients today.** The `APPOINTMENT_BOOKED`/`CANCELLED`/`RESCHEDULED`
  kinds are staff bell notifications. A patient's first message about a booking is the reminder the day before
  (`outbound-messages.ts`), whose buttons confirm, move or cancel. A chatbot booking is answered inside the chat.
- **Messaging needs the patient's WhatsApp opt-in** (consent purpose `WHATSAPP_COMMS`), as the reminders and
  `VACCINE_DUE` do.

## 3. Proposed design

### 3.1 Data
- **`doctor_service_caps`** `(tenant_id, doctor_id, branch_id, weekday, service_id, cap int > 0)`, unique on
  `(doctor, branch, weekday, service)`. A row means a cap; no row means none, so "empty = no cap" is a delete. It is kept
  apart from the dated template rows, so changing working hours from a date does not silently drop or duplicate caps.
  See Q2 and Q3.
- **`AppointmentStatus` gains `PENDING_DOCTOR_APPROVAL`.** Transitions:
  - approve → `BOOKED`;
  - decline → `CANCELLED`, with the reason "declined by the doctor";
  - cancel by reception → `CANCELLED`, as for any booking;
  - reschedule keeps the state.

  Check-in from pending: see Q5.
- **`NotificationKind` gains `BOOKING_PENDING_APPROVAL`** (to the appointment's doctor) and **`BOOKING_DECLINED`** (to
  reception).
- **The day off:**
  - one `schedule_exceptions` row (BLOCKED, whole day, that doctor);
  - one audit event for the block;
  - per booking messaged, one `outbound_message_intents` row of a new kind `DOCTOR_DAY_OFF` and one audit event.

### 3.2 The cap check (API, one function)
`capFor(doctor, branch, clinic date, service)` and `liveCount(…)` decide `{ remaining, cap }`. It runs inside the
booking's own transaction, after a transaction-scoped advisory lock on `(tenant, doctor, date, service)`. Without the
lock, two bookings racing at "one left" would both pass. Outcome by caller:
- the bot or web chat → refused `SERVICE_DAY_CAP_REACHED`, with the next days that have room;
- `DOCTOR` → booked normally;
- anyone else → created `PENDING_DOCTOR_APPROVAL`.

The month and day endpoints return `remaining`/`cap` per capped service, so the dialog, the month shading and the bot all
read the same numbers.

### 3.3 Screens
- **The weekly template:** a caps block under each worked weekday, with one number field per service (Q4 decides which
  services).
- **The booking dialog:** «باقي {n} من {cap}» beside each capped service before a slot is chosen. At zero left, a plain
  line says the booking will wait for the doctor's approval.
- **The month book:** a day where every capped service is full is shaded, and says so on hover.
- **Queue and day view:** pending bookings get a status badge and timeline tone of their own (measured against the status
  ramp by `status-colour-separation.spec.ts`), and are left out of arrived/waiting counts.
- **The doctor's home:** a «بانتظار موافقتك» tile with approve/decline. On that day's home, pending bookings come first.
  The bell carries the notice.
- **«إجازة اليوم»:** a dialog on schedule settings (doctor, date) shows "{n} bookings on that day; {m} patients will be
  messaged; {k} cannot be (no WhatsApp opt-in, or no connection)". On confirm it writes the block, then the intents.

### 3.4 WhatsApp
- **The day off:** a new template `doctor_day_off_v1`, proposed in `whatsapp-templates.ts`. Its draft wording:
  «مرحباً {{1}}، نعتذر عن إلغاء موعدك في {{2}} مع {{3}} يوم {{4}} لظرف طارئ. للحجز في موعد آخر يكفي الرد على هذه
  الرسالة.» It is sent only under the name in `WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE`, held unsent until then.
- **With no WhatsApp connection,** the day is still blocked, no intent is written, and the result says nobody was messaged.

## 4. Breaks to prove (from the brief)

1. A chatbot booking beyond the cap is refused.
2. A reception booking beyond the cap is created pending and holds its slot against the chatbot.
3. A doctor's own booking beyond the cap is accepted.
4. Approve and decline each do exactly their effects.
5. A cancelled booking frees a place.
6. A day off with no WhatsApp connection still blocks the day and says nobody was messaged.

## 5. Estimate
About 4 days, one PR, one preview:
- schema, the cap check and its lock, the state and its transitions: 1.25
- the chatbot and web chat refusal with next days: 0.5
- the template caps editor and the dialog numbers: 0.75
- approve/decline, the notices and the doctor's tile: 0.5
- the day off with its preview, template and audit: 0.5
- the queue, day view and month shading: 0.25
- tests and the breaks: 0.25

## 6. Questions for the founder

**Q1. "The usual WhatsApp confirmation" on approval does not exist.** No booking confirmation is sent to patients today;
the first message is the reminder before the visit. Options:
- (a) approval sends nothing new; the pending booking simply becomes eligible for the normal reminder;
- (b) a new approved template, «تم تأكيد موعدك…», sent on approval and held until its env var is set like `VACCINE_DUE`.

Recommended: (b). Otherwise a patient booked far ahead hears nothing until the day before.

**Q2. Two branches, one weekday.** Templates are per branch. Is a cap per branch (the doctor's Tuesday in Maadi and
Tuesday in Nasr City each have their own), or one cap across the doctor's whole day? Recommended: per branch, because
reception books per branch.

**Q3. Caps and dated templates.** When working hours change from a date, should the caps change from that date too, or
stay as they are? Recommended: caps are not dated; they stay until edited, kept in their own table (§3.1).

**Q4. Which services appear in the caps editor?** Services are clinic-wide, so every active service would be listed for
every doctor. Options:
- (a) all active services;
- (b) only CONSULTATION-type services;
- (c) only services this doctor has been booked for in the last 90 days, plus an "add service" control.

Recommended: (a) for now, with a specialty tag on services kept for the later release already noted in CHARTS-DESIGN.

**Q5. A walk-in past the cap at the desk.** The walk-in becomes pending and waits for the doctor. May reception check
them in (ARRIVED/WAITING) while pending, or only once approved?
- (a) check-in allowed while pending, and the doctor approves from the queue;
- (b) check-in only after approval.

Recommended: (a). The patient is physically present, and (b) leaves them at the desk while the doctor is with someone else.

**Q6. Who may approve or decline.** Only the appointment's own doctor, or also an owner or admin (or another doctor
covering)? Recommended: the appointment's doctor only; an admin can still cancel it like any booking.

**Q7. What does the day off do to the bookings themselves?** The brief blocks the day and messages the patients.
Options:
- (a) the bookings are cancelled with the reason «إجازة الطبيب», freeing their places, and the message offers a new time;
- (b) they stay on the day until each patient replies.

Recommended: (a). A blocked day with live bookings on it would show them on a day nobody works, and (b) leaves reminders
going out for appointments that will not happen.

**Q8. Who can declare «إجازة اليوم», and for which dates?**
- Who: anyone holding `doctorSchedules.manage` (the doctor for themselves, owner and admin for anyone), the same as
  today's exceptions?
- When: today and future dates only?

Recommended: yes to both.

**Q9. The public web chat at `/book`** is patient-facing like the chatbot. Recommended: it refuses at the cap exactly
as the chatbot does.

**Q10. The doctor's own booking.** "The doctor may book over the cap" is read from the validated role, so it covers the
booking dialog and the follow-up booking. Does an owner or admin who also practises (the admin-doctor case) count as the
doctor when booking for themselves? Recommended: yes, when the appointment's doctor is their own doctor record.

**Q11. Template wording.** The draft in §3.4, and the approval confirmation if Q1 is (b), need your reading before
`scripts/whatsapp-templates.ts` submits them to Meta.

## 7. Rulings (founder, 2026-11-16)

- **Q1:** a new approved confirmation template, held behind its env var like `VACCINE_DUE`. It is sent on the doctor's
  approval **and on every booking reception creates** (today none is sent at all); the chatbot keeps confirming in the
  chat. Wording: «مرحبًا {{1}}، تم تأكيد موعدك في {{2}} مع {{3}} يوم {{4}} الساعة {{5}}. في انتظارك.»
- **Q2:** caps are per branch.
- **Q3:** caps stay until edited; they are not dated with the template.
- **Q4:** the editor lists all active services.
- **Q5:** reception may check in a pending patient; the queue shows them to the doctor as «بانتظار موافقتك»; **starting
  the visit counts as approval.**
- **Q6:** only the appointment's own doctor approves or declines.
- **Q7:** the day off cancels each live booking with the reason «إجازة الطبيب», freeing its place.
- **Q8:** whoever manages schedules, for today and future dates only.
- **Q9:** the public web chat refuses at the cap like the chatbot.
- **Q10:** an owner or admin who also practises counts as the doctor, under their own doctor record.
- **Q11:** the day-off wording is «مرحبًا {{1}}، نعتذر عن إلغاء موعدك في {{2}} مع {{3}} يوم {{4}} لظرف طارئ. للحجز في
  موعد آخر، رُدّ على هذه الرسالة وسنتواصل معك.»

**Pending is a marker beside the status, not a status (ruled the same day).** Q5 lets a pending patient be checked in
while the queue still shows «بانتظار موافقتك», and check-in already moves the status to ARRIVED then WAITING, so one
status could not hold both facts. `appointments.pending_approval_since` is set when reception books past a cap; the
booking keeps its ordinary status (it holds its slot through the existing constraint), sends no confirmation and no
reminder, and is left out of arrival counts. Approve clears the marker and queues the confirmation; decline cancels the
booking; the queue's `start` clears it as the approval Q5 rules. `AppointmentStatus` is unchanged.

**Breaks to prove, added at the ruling:** starting a pending patient's visit approves it, and a reception booking sends
the confirmation only when its env var is set.

## Schedule settings (ruled 2026-11-26)

- **No week view.** The week grid and its navigation are removed; the calendar export still exports this week.
- **A default break,** start and end beside the working hours, applied to every working day unless a day has its own breaks
  in the breaks section. It is inferred from the per-day rows by the hours' majority rule, so the schema is unchanged: a
  day with no breaks, or exactly the default it followed, takes the new default; a day with breaks of its own keeps them.
  «بلا استراحة» clears it.
- **Working days, breaks, services and daily caps fold** like the visit sections (`CollapsibleSection`), compact, open when
  they hold something.

## Schedule settings restructured (ruled 2026-11-26, on the #323 preview)

Replaces the default break and the working-days and breaks sections above. The week view stays removed.
1. **«حجز إجازة» is the first block,** outside the folding sections: a start and an end date, the day count shown, a
   preview of the bookings, then one confirm. Every day is blocked and every booking in them cancelled with «إجازة الطبيب»,
   the day-off notice queued where it can go, as §1.3 did for one day. The endpoint takes an optional `to`; the range runs
   in one transaction, so a day refused mid-range blocks none. At most 62 days, an end before the start refused.
2. **Five folding sections follow,** each a title and an arrow, the open or closed choice remembered per viewer as the
   visit's are:
   - **«ساعات عمل الطبيب»:** from, to, one or more fixed breaks that every working day takes, and the validity period.
   - **«أيام الراحة»:** the weekly rest days.
   - **«مواعيد استثنائية»:** one list merging the old working-days and breaks sections. A row is a weekday from a list
     that leaves out the rest days, from, to, and a kind, exceptional hours or a break, with an add button. Rows are
     weekly: an hours row replaces that weekday's hours, a break row adds a break to it.
   - **«الحد اليومي لكل خدمة»:** rows of a day, a service, the cap and save. A service with no row on a day is open.
     Saving writes that day's caps whole, and a row moved to another day lifts its cap on the old one.
   - **«أيام وأوقات غير متاحة»,** the one-off dates, unchanged. The ruling named it «أيام وأوقات متاحة»; read as this
     section, since nothing else is unchanged, and its title kept as it was.
- **The schema is unchanged.** The fixed breaks and the rows are read back from the one-row-per-weekday templates: the
  fixed breaks are the set most working days share, an hours row is a day whose hours differ, a break row is a break beyond
  the fixed ones. A day that lacked one of the fixed breaks gets it on the next save.
- **"Once on a date" is gone from the weekly rows;** a one-off change is an entry in the unavailable times.
- **«الخدمات التي يقدّمها الطبيب»** is not among the five; it stays, folding, after them, for the founder to place or drop.

Accepted as built on the #323 preview at `18837b8` (2026-11-27):
- **«أيام وأوقات متاحة» is «أيام وأوقات غير متاحة»,** the one-off unavailable dates, with its title as it was.
- **«الخدمات التي يقدّمها الطبيب» stays** as a sixth folding section, after the five.
- **No "once on a date" in «مواعيد استثنائية»:** its rows repeat weekly, and a one-off change is an unavailable time.
- **A saved schedule is rebuilt from the pattern and the rows:** a day that lacked one of the fixed breaks gains it on
  the next save, and break names are not kept.
