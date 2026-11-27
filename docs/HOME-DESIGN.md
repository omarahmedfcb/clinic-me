# Home screen per role (founder's ruling, 2026-11-15)

Replaces the placeholder at `/` («لا يوجد شيء هنا بعد…», `AppShell.tsx`, the router's last branch). **Built only from data
the API already serves: no new table, and (pending Q1) no new endpoint.** Arabic and English, RTL first. Each number links to the
screen it counts. An empty day says so in one friendly line, never "under development".

## 1. Every role

- **Greeting:** "صباح الخير / مساء الخير، {name}" by time of day. The name is `me.user.fullName` from `/api/auth/me`.
  "Morning" runs until 12:00, then "evening". The hour is the clinic's (`lib/clinic-clock.ts`, the display zone), never the
  device's: the clinic-clock fix of 2026-11-15 moved every "today", date and time on screen onto that one helper.

## 2. DOCTOR

| Shown | From (existing) | Links to |
|---|---|---|
| Today's appointments by state: arrived (ARRIVED), waiting (WAITING + PAUSED), in consultation (IN_CONSULTATION), done (COMPLETED) | `GET /api/schedule/day/bookings` (the doctor's own, as the API narrows). Not `/queue/today`, which drops COMPLETED | `/queue` |
| Next patient: the WAITING entry waiting longest, name and scheduled time | `GET /api/queue/today` | `/queue` |
| Open drafts not completed | `GET /api/visits/open` (the "OPEN" tab of Consultations) | `/visits` |
| "Start the day" | — | `/queue` |

## 3. RECEPTION

| Shown | From (existing) | Links to |
|---|---|---|
| Today's bookings per doctor | `GET /api/schedule/day/bookings` (today, every doctor the desk sees) | `/day` |
| Arrived | the same, status ARRIVED/WAITING/IN_CONSULTATION/PAUSED/COMPLETED | `/queue` |
| Late: BOOKED or CONFIRMED with `scheduledStart` before now, not yet checked in | the same | `/day` |
| Unpaid charges: count of `charges` with a balance, and `outstandingMinor` | `GET /api/payments/overview` (`payments.read`) | `/payments` |
| Failed WhatsApp messages today | `GET /api/whatsapp/outbound/failed-today` (new, Q1: a count in the clinic's own day, `appointments.read`) | — |
| "Check in" | — | `/queue` |

## 4. ADMIN / OWNER

The reception block above, plus:

| Shown | From (existing) | Links to |
|---|---|---|
| Today's revenue | `GET /api/reports/payments?period=DAY` (`reports.financial`) | `/reports` |
| This month's revenue | `GET /api/reports/payments?period=MONTH` | `/reports` |
| This month's net (`EXPENSES-DESIGN` §7.6) | `GET /api/reports/profit-and-loss` for the month (`expenses.read`) | `/expenses` |
| Subscription ending | `me.subscriptionNotice` (#204: last 14 days, ADMIN/OWNER only) | — (the banner's own text) |
| Unread NOMED team replies | `GET /api/team-threads` (`unread` per thread) and `GET /api/operator-messages/unread` | `/messages` |
| Doctor-limit requests under review | `GET /api/doctor-limit-requests` (PENDING) | `/doctors` |

A number the caller's permissions do not allow is not fetched and not shown. The screen asks only for what the role may read,
so a refusal never reaches the page.

## 5. Questions for the founder

**Ruled 2026-11-15:** Q1 (b), a count route with no link; Q2 (a), build without #151; Q3 as written, no grace minutes.

- **Q1. Failed WhatsApp messages have no clinic-side endpoint and no clinic screen.** Failed intents are counted only by the
  operator console (`platform_*` functions). Options: (a) drop the line from v1; (b) a read-only count endpoint over
  `outbound_message_intents` (status FAILED, today, this clinic), with no new table, but a new route, which the ruling
  excludes. Recommended: (b) as a count with no link, since there is no screen to link to.
- **Q2. Open PR #151 ("6d: the owner's day", 2026-09-19) overlaps the ADMIN/OWNER block.** It adds an owner's-day endpoint
  (`billing/owner-dashboard.ts`) and a ReportsPage panel, unmerged for two months. Options: (a) leave #151 aside and build
  the owner block from the reports endpoints above; (b) land #151 first and read its endpoint. Recommended: (a); #151 can
  then be closed or reshaped as the Reports page panel it already is.
- **Q3. "Late"** is read as a booking whose start has passed with no check-in (BOOKED or CONFIRMED). No grace minutes. Say if
  there should be some.

## 5b. The founder's review of #290 (2026-11-15), as built

- **Colour, through the existing tokens only** (`HomeTiles.tsx`, `data-tone` on each tile): arrived and done `success`,
  waiting `info`, late, failed messages and open visits not completed (the doctor's overdue items) `danger`, unpaid
  `warning`, revenue `primary`. The greeting and section headers stay plain. `danger` and `warning` show only when the
  count is above zero, so a quiet day is not painted as an alarm. Not named in the review, so left as chosen and open to
  change: in consultation `info` (beside waiting), bookings, the next patient, unread messages and limit requests plain.
  The app has no dark theme yet; the tiles name tokens only, so one will restyle them.
- **Tokens, after the preview (2026-11-15):** `success`, `info` and `primary` were one teal, so the tiles read alike.
  Fixed at the token level only: `success` is a green (#1f7a3d, soft #ebf7ee) and `info` a calm blue (#2a5fa8, soft
  #eff8ff, the light-blue free-slot tint the in-consultation grey was placed against at 3.15:1). Primary, warning and
  danger are unchanged. The timeline's in-consultation bar was the one other screen that leaned on `success`; it now
  names `primary`, the same teal it already drew, because a green there measured deltaE 10.2 from ARRIVED.
  `web-palette-separation.spec.ts` asserts hue and deltaE apart and AA text on each tint. Screenshots per role, from a
  stack on `clinic_os_test` seeded for the day: `docs/home/doctor.png`, `reception.png`, `owner.png`, `admin.png`.
- **Navigation:** «المواعيد» left the sidebar. «اليوم» is `/`, the home, and owns `/day`; `HOME_PATH` is `/`, where a
  login lands and where the route guard sends a refused screen. The month book stays at `/appointments`, opened by
  «استعراض الشهر» on the home (for `appointments.read`) and on the queue; the queue's item owns it, so its capability
  guards the address.
- **Time:** one formatter, `i18n/time.ts`: 12-hour, «ص/م» in Arabic and AM/PM in English, by the interface locale.
  Arabic sits in a right-to-left isolate so it reads in order inside a left-to-right `.numeric` span. Each screen keeps
  the time zone it already used. Printed clinical sheets keep `printedTime`'s 24-hour form (D45). The Arabic patient
  sheets print no time today. `web-locale.spec.ts` fails on any new `toLocaleTimeString`, `toLocaleString` or hour
  option outside the formatter; the login footer's build stamp stays on its allow-list.

## 5c. The day's timeline on the home (founder's note on the #290 preview, 2026-11-15)

The interactive day timeline had become unreachable for a doctor once «اليوم» pointed home. It is now embedded below the
tiles for every role holding `appointments.read`: `DayTimelineSection` is the day view's own control row (the doctor as a
label for a doctor, a picker for everyone else; the date; previous/today/next), `DayBody`'s timeline with its empty states,
and the detail panel a tap opens. It loads through `useDayView`, so there is one data path and one "today"
(`clinicToday`). `/day` renders the same section, with its KPI cards, at its address unchanged.

**The founder's review of the combined preview (03ceaac, 2026-11-16):** the greeting uses the first name only, a compound
Arabic first name kept whole (a first token of عبد, أبو, أم or أبي takes the second with it; `firstName` in `home-api.ts`),
and a doctor is addressed «د. {name}» / "Dr {name}". Under it, today's weekday and full date in the clinic's calendar,
through the shared date formatter. The doctor's next patient is whoever checked in (ARRIVED or WAITING) and waited
longest, else the next booked one; a checked-in one's tile reads «ابدأ الكشف» and starts the visit by the queue's own
path (the `start` move under compare-and-set, then the record; a refusal goes to the queue), otherwise it opens the queue.

## 6. Estimate

≈ 2.5 days, one PR, one preview: the three role blocks and their loaders 1.25; greeting, empty-day lines and strings (ar/en) 0.5;
tests and the breaks 0.5 (a doctor never sees revenue; reception never fetches the financial report; an empty day shows its
line; each number's link); preview 0.25. Then T (CHARTS-DESIGN §6, §8: 2.5 days).

## 7. The sidebar for a practising owner or admin (founder's ruling, 2026-11-21)

An owner or admin who is also a doctor (a membership with a doctor record; `/me` shows it as `visits.readContent`, which
only the doctor record grants an owner or admin) works the doctor's day
first. Their sidebar keeps the doctor's daily entries at the top. Every admin-only entry folds into one compact group,
«إدارة العيادة», whose header carries an arrow that shows and hides it.

- **At the top, always open:** «اليوم», «قائمة الانتظار», «الكشوف», «مرضاي» (`shell.nav.today`, `queue`, `visits`, `myPatients`),
  and «المدفوعات».
- **In the group:** staff, doctors, schedules, services, the patient book, reports, the audit log, messages, settings, and
  the new attendance, inventory and expenses sections. Each keeps its own capability rule, so the group
  shows only what that person may open.
- **Membership is a list in `navigation.ts`** (`group: "admin"` on each item), not derived from the capability matrix.
  A doctor holds `doctorSchedules.manage` and `reports.financial` as OWN, so a rule like "what a plain doctor lacks"
  would leave schedules and reports at the top, against the ruling. A spec pins the list.
- **State:** closed on first use, and remembered per user in `localStorage` under `sidebar-admin-open:<userId>`. Reads and
  writes are wrapped in `try`/`catch`, exactly as the visit sections' memory (`CollapsibleSection.tsx`); without storage
  the group starts closed.
- **The current section is never hidden.** When the open route belongs to a closed group, the group header is marked
  current, and the group opens without changing the remembered choice. Rejected: forcing it open and saving that, which
  would undo the person's choice on every visit to settings.
- **Everyone else's sidebar is unchanged:** a non-practising owner or admin, reception, a doctor. There is nothing to fold
  when there is no doctor's day to put first.
- **Estimate:** 1.5 days (the group, the list, the memory, specs for each role, and the hidden-current case), plus 0.5 for
  the preview.
- **Ruled on PR #309:** payments and the patient book stay inside the folded group.
- **Reversed on the #310 preview (2026-11-21), for payments only:** payments comes out of the group and stays at the top with
  the four daily entries, because doctors use the payments list in their ordinary day. The patient book stays in the group.
- **The «د.» title (founder's note on the #310 preview):** the home greeting addresses as «د.» any membership holding an
  active doctor record, whatever its role. `/me` returns `holdsDoctorRecord` beside the user's name; before this the
  greeting keyed on the DOCTOR role, which missed a practising owner or admin.

## 8. A practising owner or admin's home, and «لوحة الإدارة» (founder's ruling on the #317 preview, 2026-11-22)

- **Why the next-patient card was empty:** the home chose its content by role, so a practising owner or admin got the owner's
  home, which embeds the desk's block. The desk has no next-patient card, only the «تسجيل الوصول» button, and its "arrived"
  count is the whole clinic's. The doctor's card was never rendered.
- **A practising owner or admin gets the doctor's home exactly:** the greeting, today's states, the next patient with their
  data, open drafts, pending approvals and the timeline. The API reads the whole clinic for an owner or admin, so the home
  narrows to their own doctor row: the day's bookings by `doctorId`, the queue by its entries' `doctorId`, the timeline pinned.
- **Every owner block moves to `/dashboard`, «لوحة الإدارة»,** the first entry in the folded admin group: today's and the
  month's revenue, the month's net, unpaid claims, failed WhatsApp, per-doctor bookings, the subscription notice, unread team
  messages, limit requests. Each block keeps its own capability. The page is the non-practising owner's home component.
- **The entry is gated on `clinicSettings.manage`,** the capability its limit-requests block reads, held only by owner and
  admin, so the gate is one the screen needs. A non-practising owner or admin sees the entry too, and keeps the home as before.
- **The second preview (2026-11-22), two notes.** «تسجيل الوصول» is the desk's action and is not on «لوحة الإدارة»; the desk's
  counts stay, and the non-practising owner's home keeps the button. And the approvals card failed for a practising owner:
  `GET /transfers` needs `patients.transfer.read`, NONE for OWNER, which no doctor-record grant carried, and the transfers service
  narrowed to the caller's own doctor only for the DOCTOR role. A practising owner now holds `patients.transfer.read` and
  `patients.transfer` at own; the service narrows by the level held, as desk, credit and queue already do. A practising admin
  held both at full and was unaffected.

**Ruled 2026-11-26:**
- **The desk's check-in button reads «وصول مريض»,** not «تسجيل الوصول», so it is not taken for the staff's own attendance
  check-in.
- **«ابدأ اليوم» is removed from the doctor's home,** button and string; the queue is a tile away.
- **The browser's icon is the NOMED logo's symbol,** cut from `public/brand/nomed-logo.png` at 16, 32, 180, 192 and 512
  (`favicon-*.png`); the older mark's icons are deleted. The words of the logo are unreadable at 16 px, so the symbol
  alone is used.
