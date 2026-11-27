# Staff attendance and salaries — design, version 2

Status: the founder's rulings on the #319 preview (2026-11-24), replacing version 1 (the kiosk, the PIN and the signed-in
self check-in). Release 2, after expenses. Built on the same branch, reusing staff records, sessions, marks and their
history, the paid-month lock, salary payments, the expense row and branch points.

Staff hold **no login and no account**. Each has one personal link, bound to the first device that opens it. On that
page they check in and out with a selfie and the browser's location, and ask for a leave day or a late arrival. The
admin works from a monthly grid of one-letter cells and pays the month, which writes one salaries row to the expense
ledger (`docs/EXPENSES-DESIGN.md`) and locks it.

**Doctors have no attendance in this release.** Nothing here reads or writes a doctor's schedule.

---

## 1. Staff and branches

- **A staff member** is registered by the admin with:
  - name;
  - WhatsApp number, E.164, parsed with the clinic's country;
  - branch;
  - shift start and shift end;
  - weekly rest day;
  - active or inactive.
- One record belongs to one branch. Someone who works in two branches has two records (v1 ruling, kept).
- **A branch** gains three settings:
  - working days per week, **5 or 6**, with the weekdays it is closed;
  - an attendance point;
  - a radius, **200 m** by default, between 25 and 5000.
- The shift sets the day. Its length is the hours of a working day. Lateness counts from its start, and overtime from its
  end.

## 2. The personal link

- The admin issues one link per staff member: `/w/<token>`.
  - The token is 256 bits from the CSPRNG.
  - Only its SHA-256 is stored, as for the visit-papers link.
  - The link is shown to the admin when it is issued; the admin copies it.
- **Bound to the first device that opens it.**
  - On first open, the page makes a random device key and keeps it in the browser's storage.
  - The server stores the key's hash against the link.
  - Every later request carries the key. Any other device is refused with «هذا الرابط مفعّل على جهاز آخر. اطلب من
    الإدارة رابطًا جديدًا.»
- **Re-issuing** revokes the old link and makes a new one, unbound.
- **WhatsApp:** sending the link uses a tenth held template, `staff_attendance_link_v1`, named by
  `WHATSAPP_STAFF_LINK_TEMPLATE`. Until Meta approves it the variable is unset, and the send is wired but inactive: the
  screen says the template is awaiting approval, and nothing is sent.
- **The token is the staff member's only key.**
  - It is rate-limited.
  - Every refusal is recorded like a sign-in refusal, through one SECURITY DEFINER function: unknown token, revoked
    link, other device, throttled, and each refused press with its reason.

## 3. The staff page

1. **First open:** an Arabic consent screen for the photo and the location. Agreeing records the time, the device and
   the address.
2. **Enrolment:** one face photo. It is stored, together with the face descriptor computed on the device.
3. **After that, two buttons only:** «تسجيل الحضور» and «تسجيل الانصراف». A «طلب» button sits under them, and below
   that the person's requests and every change to their record.

**Each press** takes a selfie through the camera and the browser's location, and is refused with the exact reason
when:

| Reason | Shown |
|---|---|
| location permission refused | «رُفض إذن الموقع. اسمح للمتصفح بالموقع ثم أعد المحاولة.» |
| location unavailable | «تعذّر تحديد موقعك.» |
| outside the radius | «أنت خارج نطاق الفرع (… متر من نقطة الحضور).» |
| camera refused | «رُفض إذن الكاميرا.» |
| no face found | «لم يُعثر على وجه في الصورة.» |

- **The face is compared on the device** against the enrolled descriptor. A mismatch is never a refusal: the press is
  recorded with the flag «الوجه لا يطابق», which the admin sees on the cell.
- **Selfies** are stored on the office storage under the staff member. Only the admin and the owner can see them. They
  are cleared with the positions after 90 days.

## 4. Requests

- «طلب» asks for **a leave day** or **an expected late arrival**, with a date, a time (for lateness) and a note.
- **Pending requests** appear:
  - in a tab of the timesheet;
  - as a count on «لوحة الإدارة», for the admin and the owner.
- **Approval:**
  - a leave request marks the day **V**;
  - a lateness request excuses that day's lateness from deduction.
  - Both are written as mark rows, so they show in the change log.
- **Rejection** carries a note.
- The staff page shows each request's status.

## 5. The admin's grid

- Staff are rows and the month's days are columns. Each cell is one letter, coloured from the design tokens:

| Letter | Meaning | Tone |
|---|---|---|
| P | present | success (green) |
| A | absent | danger (red) |
| L | late | warning (yellow) |
| R | rest: the person's rest day, or a day the branch is closed | neutral (grey) |
| H | clinic holiday | primary (blue) |
| V | approved leave | info |

- **Overtime** is a numeric badge on the cell, in dark green.
- **Lateness is computed, never entered:** the first check-in minus the shift start. **Overtime:** the last check-out
  minus the shift end, and every worked hour on an R or H day (v1 ruling, kept).
- **Editing:**
  - The admin sets any cell to any state directly, and adds a check-in and check-out to an empty day.
  - A column header marks the branch's holiday.
  - Every change is a row behind the grid, with the admin and the time. It is shown in the change log and on the staff
    member's page, and nothing is edited or deleted (v1 ruling, kept).
- Tabs: the grid, pending requests, staff (registration and links), branch settings.

## 6. Salary at month end

| Line | Rule |
|---|---|
| Monthly salary | entered by the admin |
| Working days | the month's days on which the branch is open, less marked branch holidays |
| Day wage | salary ÷ working days |
| Hourly | day wage ÷ shift hours |
| Lateness deduction | late minutes × hourly ÷ 60, excused lateness not counted |
| Absence deduction | absent days × day wage; approved leave (V) is not absence |
| Overtime | overtime minutes × hourly ÷ 60 × multiplier (default 1) |
| **Computed** | salary + overtime − lateness − absence |
| **Final amount** | editable, prefilled with the computed figure |

- Each line is rounded half-up once, and the computed total is the sum of the rounded lines.
- **«صرف الراتب»** writes the payment and, through `writeModuleExpense`, its SALARIES expense row, and locks the month.
- The owner voids a payment with a reason, which voids its expense row and reopens the month (v1 ruling, kept).

## 7. Permissions

- `attendance.manage` (OWNER, ADMIN): everything on these screens.
- `salaries.pay` (OWNER, ADMIN): the calculator. **Revocable by the owner per admin**, through the v1 grant layer
  (`membership_capability_grants`), unchanged.
- **Staff hold no capability.** The token is their only key, and the staff endpoints carry no membership.
- Removed from v1: `attendance.self` and `attendance.kiosk`.

## 8. Tables (changed from v1)

| Table | Change |
|---|---|
| `staff_members` | − membership_id, pin fields, hours_per_day; + whatsapp_e164, shift_start, shift_end (CHECK end > start), face_descriptor, face_photo_key, enrolled_at |
| `branches` | + attendance_week_days (5 or 6), attendance_closed_weekdays (7 − days of them) |
| `staff_links` (new) | staff_member_id, token_hash (unique), device_hash (set once), bound_at, issued_by, revoked_at (set once) |
| `staff_consents` (new) | link_id, staff_member_id, consented_at, ip, user_agent, text_version; insert only |
| `attendance_sessions` | per end: latitude, longitude, accuracy_m, distance_m, selfie_key, face_match (MATCHED, MISMATCH), face_distance, mode (LINK, ADMIN), actor, ip, user_agent |
| `attendance_marks` | kinds: STATE (with a state letter), HOLIDAY, CHECK_IN_SET, CHECK_OUT_SET, EXCUSE_LATENESS, WITHDRAW; LATENESS removed |
| `attendance_requests` (new) | staff_member_id, branch_id, kind (LEAVE, LATE), clinic_date, expected_time, note |
| `attendance_request_decisions` (new) | request_id (unique), decision, note (required on rejection), decided_by, mark_id |
| `staff_link_refusals` (new) | tenant_id (nullable), staff_member_id, reason_class, ip, user_agent; written only by a definer function |

## 9. Retention

A daily job (`npm run attendance:positions`, DEPLOY.md §7d) works on sessions older than 90 days:
- it deletes each selfie from storage;
- then it clears the session's positions and selfie keys, as the system actor.

The verified state, the face flag and the enrolled photo stay.

## 10. Decisions taken here, for the founder to confirm

1. **Device binding is a key the page makes, not a fingerprint.** Fingerprints change with browser updates and cost
   privacy. Clearing the browser's data counts as a new device, so the person asks the admin for a new link.
2. **The link cannot be shown again** once issued: only its hash is stored. To recover it, the admin re-issues.
3. **Staff writes are made as the system actor.** The staff member is named in each row, and the address and device
   are in the audit.
4. **The face comparison is the device's claim.** The server cannot verify it, so the selfie is stored for the admin to
   look at.
5. **Two refusal reasons beyond the five listed:**
   - a position less accurate than the radius, «موقعك غير دقيق بما يكفي»;
   - a branch with no point set, «لم تُحدَّد نقطة حضور لهذا الفرع».

   Without them, "inside the radius" cannot be decided.
6. **Which weekdays a branch is closed** is chosen with the 5 or 6 days. It defaults to Friday, and to Friday and
   Saturday for a 5-day branch.
7. **A shift does not cross midnight.**
8. **Lateness has no grace minutes.** Arriving before the shift start is not overtime.
9. **An approved late arrival excuses lateness only up to the approved time** (ruled on the v2 preview, 2026-11-24): minutes
   after it are deducted as usual. The approval's mark carries that time as an instant on the clinic's day.
10. **Re-issuing a link keeps the enrolled face.** The admin can clear the face, so the next open enrols again.
11. **The enrolled photo is kept while the record exists.** Only selfies are cleared after 90 days.

## 11. Estimate

| Part | Working days |
|---|---|
| Migration rework, registries, the link and refusal functions | 2 |
| Link, binding, consent, enrolment, press with its refusals, selfie storage and clearing | 3 |
| On-device face detection and comparison (`@vladmandic/face-api`, approved 2026-11-24) | 1.5 |
| Requests and their decisions, the dashboard count | 1.5 |
| The grid's states, computed lateness and overtime, admin sessions, the salary rework with its specs | 2.5 |
| Screens, specs, preview | 2.5 |
| **Total** | **13** |

## 12. As built, and what is open

- **The face threshold is 0.55** on the face-api descriptor distance. The device reports the distance and the server
  alone decides the flag, so the threshold is in one place (`staff-page.ts`).
- **Photos are capped at 60 kB** of JPEG, because the API keeps its 100 kB JSON limit. The page draws the frame at 360 px
  and lowers the quality until it fits.
- **The WhatsApp send is inactive twice over.**
  - With `WHATSAPP_STAFF_LINK_TEMPLATE` unset, it says the template awaits approval.
  - Once set, it says the send to staff is not built. The outbound intents address patients and appointments, so a
    staff number needs that table and its sender extended. That is the next step once Meta approves.
- **The device key is lost if the browser's data is cleared.** That reads as a second device, and the admin
  re-issues the link (§10.1).
- **A selfie is stored before its session row is written.** A press refused by the database after that point, such as
  a paid month, leaves an orphan file that no key names.
- **The cell legend's L tone is the design system's warning token.** "Yellow" in the ruling is read as that token.

Ruled on the approved preview at `aa96bea` (2026-11-24):
- **The payslip is Arabic**, the fourth exception to Q45 in PHASE-4.md: it is handed to staff, not to a patient.
- **OpenStreetMap's public tiles are accepted for this release.** A contracted tile source is on the post-rollout list
  (CHARTS-DESIGN §10.1).
- **A Google short link stays refused with its explanation.** No server-side lookup.

## «إضافة موظف» (ruled 2026-11-26, corrected the same day on the #323 preview)

- **Staff records are independent of users.** «إضافة موظف» always makes a standalone record with a name and a WhatsApp
  number, even for someone who has an account; there is no choice of an existing user and no link to a membership.
- **The link built for the preview is withdrawn before landing:** its migration, `staff_members.membership_id`, the
  picker and the copying of name and number are removed. A membership sent to the create endpoint is refused (400), and
  the attendance suite checks the table has no such column.
- So a receptionist with an account who also checks in is two things the clinic keeps apart: her account, and her staff
  record by name and number. A change to one does not reach the other, by design.
