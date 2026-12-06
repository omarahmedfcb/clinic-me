# Design system, v2

Ruled by the founder on 2026-11-29, from three reference mockups in `docs/design/refs/` (`doctor-home.png`, `reception.png`,
`visit.png`). The mockups define the visual language the whole app adopts. Their logo rendering and their field and label
names are ignored: the app's own names and the existing colour tokens stay. The tokens live in `apps/web/src/index.css`
(`@theme`); the primitives in `apps/web/src/design-system/`.

v2 is built in stages. **Stage one** (`feature/design-v2-shell`) is the tokens, the shared primitives, the shell, the
doctor's home, the reception home and «لوحة الإدارة». **Stage two** (`feature/design-v2-visit`) is the visit screen
(§5.1). **Stage three, first half** (`feature/design-v2-ops`) is the daily screens (§5.2), and **its second half** (`feature/design-v2-admin`) the administration screens and the rest
(§5.3). Every other screen picks up the new shell, the page background and the card radius and shadow through the
tokens, and nothing else.

## 1. Surfaces

| Element | Rule | Token |
|---|---|---|
| Page background | A light cool grey-green | `--color-surface-page` `#f2f6f5` |
| Cards | White, 14 px radius, a very soft two-layer shadow, no heavy border | `--radius-card` 0.875rem, `--shadow-card` |
| Gaps | 16 px between cards and between columns | `gap-4` |
| Density | Equal to the mockups on the screens rebuilt in v2 | see §1.1 |

### 1.1 Density

The v1 spacing tokens of the morning's polish pass (`--spacing-card-*`, `--spacing-tile-*`, `--spacing-row`) stay, and
every screen not rebuilt keeps them. The rebuilt screens take their spacing from the mockups: a stat cell is about 110 px
tall with a 56 px icon circle, a schedule row is 56 px with 8 px between rows, and a table row is about 52 px.

Rejected: retuning the v1 tokens to the mockups' values. That would restyle every other screen in a PR that leaves them
untouched, and undo a ruling made the same morning.

## 2. The shell

**Sidebar.** White, on the inline-start side.
- One line icon per entry (lucide, 20 px, stroke 1.75, as before).
- The active entry: a soft teal fill (`primary-soft`), a 3 px teal bar on its outer edge (the window edge), bold text in
  `primary`.
- Amber count badges (`amber-soft` fill, `amber-ink` digits) on entries that count something. In stage one that is
  «قائمة الانتظار», counting who is checked in and not yet seen, for whoever may read the queue.
- The folded «إدارة العيادة» group and its three unlabelled separators stay as ruled in v1 §4; the fold animates (§6).
- At the bottom: help, then the user block. Avatar initials (or photo), name, role and a chevron. The chevron opens the
  account menu: «بياناتي», the support link and «تسجيل الخروج». The build stamp stays under it.

**Top bar.** White, one row.
- **Start:** the clinic switcher. The clinic's mark and name (still the page's `h1`), and a chevron when the person
  belongs to another clinic; the chevron opens the list of clinics. The branch picker sits beside it where branches exist.
- **Middle:** the patient search field, wired to the existing search (`GET /patients?q=`): results drop down under it and
  a choice opens the patient. Shown only to someone who may search.
- **End:** the bell with a red dot when something is unread, and the language toggle.
- **Small screens:** the menu button at the start; the sidebar is a drawer, which slides (§6).

The mockup's placeholder «ابحث عن مريض أو رقم ملف» promises a search by file number. The existing search matches names and
phone numbers only, so stage one keeps the app's own placeholder until the file number is searchable.

## 3. Type and numbers

- **Headings** in Cairo bold (self-hosted, Arabic subset, like the other faces): a screen's title, a card's title. The
  date sits under a screen's title in muted text.
- **Body** in IBM Plex Sans Arabic. Latin letters and digits keep Inter, which comes first in the stack.
- **Digits** are Latin and tabular everywhere: `font-variant-numeric: tabular-nums` is set on `body`, not only on
  `.numeric`, so a column of figures lines up wherever it is drawn.

## 4. Primitives

| Primitive | What it is |
|---|---|
| `Card` | White, 14 px, soft shadow; an optional title in Cairo, an icon before it, and actions at the end |
| `StatStrip` | One card split by vertical dividers into cells; each cell a soft coloured icon circle, a large number and a label. The doctor's and admin's form |
| `AlertTiles` | Separate soft-tinted tiles with tinted numbers, for counts that are alerts. The reception form |
| `StatusPill` | The existing status colours, with a small icon per status before the label |
| `RowCard` | A bordered row for a person: avatar initials, the name, a line under it, and trailing content |
| `DataTable` | Gains an opt-in soft header band, `FilterPills` above it and `Pagination` under it; avatar initials and inline action buttons go in its cells |
| `HeroCard` | Solid teal with faint decorative arcs, for the single most important action on a screen |
| `ActionBar` | A sticky bottom bar for long forms: the primary action, secondary actions, and an autosave status pill |
| `EmptyState` | A soft icon circle, one sentence and one action (v1 §2 still applies) |
| motion | `motion-rise`, `motion-fold`, the drawer's slide, `useCountUp` (§6) |

Every number in a stat cell or tile keeps the rule of the home screen: a read that failed says it could not load, never
zero. A tile's tone carries meaning through the tokens only.

`ActionBar` is built and tested in stage one and adopted by the visit screen in stage two. `Tabs` (stage two) keeps every
panel mounted and hides the others, so a panel's unsaved input and its pending saves survive a switch.

Rejected: a parallel `v2/` directory of primitives. Two `Card`s would let every new screen pick the wrong one; the
existing primitives change in place, and what would restyle other screens is opt-in.

## 5. The screens of stage one

**The doctor's home** (`doctor-home.png`; also a practising owner's or admin's).
- The greeting as the title, the date under it, «استعراض الشهر» at the end.
- The four-cell `StatStrip`: arrived, waiting, in consultation, done.
- Start column: the «المريض التالي» `HeroCard` with «ابدأ الكشف» (only when the patient is waiting and the reader may
  start) and «عرض ملف المريض»; the open visits card; quick actions («مريض جديد» for someone who may create patients, and
  the queue).
- End column: «جدول اليوم» as time-cell rows. A booking is a `RowCard` with the patient's initials and a `StatusPill`;
  free time is a dashed row with «حجز موعد» for someone who may book; a break or closed time is a grey row. Previous and
  next day move the card's date.

**The reception home** (`reception.png`).
- The title, the date, and «تسجيل وصول» and «حجز موعد» at the end.
- Four `AlertTiles`: today's bookings, arrived, waiting, late.
- «مواعيد اليوم»: a `DataTable` with filter pills (all, waiting, not arrived, done), a doctor dropdown, date navigation,
  `StatusPill`s, inline «تسجيل وصول» or «عرض», and pagination.
- Beside it: the doctors' day (count per doctor, each opening the day view), the collection summary (collected today and
  outstanding, for someone who may read payments), and today's failed WhatsApp messages.
- Under it: the «أقرب موعد متاح» banner, the earliest free time today across the doctors, from the same day description
  the booking flow cuts its slots from.

**«لوحة الإدارة»** (and a non-practising owner's home): the desk's tiles and the doctors' day, revenue as a `StatStrip`,
and the alerts as `AlertTiles`. Each block keeps its capability check. A non-practising owner's home keeps the day view's
timeline under them; it was not in a mockup.

Every existing behaviour, permission rule, test id and string stays, with two moves the mockups make:
- The doctor's home draws its day as the schedule card's rows rather than the day view's timeline; a row still opens the
  appointment.
- The reception home's day is the appointments table, whose doctor dropdown replaces the timeline's doctor picker; each
  doctor's day view is one click away from the doctors' day card.

### 5.1 The visit screen (stage two, `visit.png`)

The mockup's invented parts are left out: «تحقق من المريض», the file number, «تسجيل القياسات», «بيانات توضيحية للتصميم» and its
field names. Every behaviour, permission rule, autosave and draft rule, refusal, print and test id stays.

- **Top:** the open-visit tabs, a breadcrumb («الكشوف» / the patient), the title «تسجيل الزيارة» with its icon.
- **The strip** (sticky, Q21): avatar initials, the name (opening the previous visits), sex, age, phone; the allergy pill,
  red naming the allergies when any are recorded, amber «الحساسية: لم تُسجل» when nobody has reviewed the list, neutral
  «لا توجد حساسية مسجَّلة» when it was reviewed and is empty; the visit's status pill (in consultation, paused, completed)
  and the date; the records menu; visit count, last visit, coverage; the intake card when fields are missing.
- **Three columns** of about 300 / flexible / 320 px from 1366 px. From 1200 px the start and end columns share a 288 px
  column (start above end) beside the centre; below 1200 px all three stack in reading order: start, centre, end.
- **Start:** «ملخص المريض» (the allergy notice, «عرض الملف» to the patient file for whoever may open it, the clinical
  profile); «العلامات الحيوية» as labelled rows with the unit inside the field; «الزيارات السابقة», the latest three, each
  with «عرض تفاصيل الزيارة» opening that visit in the history window, where a completed one takes an addendum.
- **Centre:** clinical only. One card with tabs: «تفاصيل الكشف» (complaint, history of present illness, examination,
  diagnosis, plan, doctor's notes); «الفحص السريري», the specialty instruments only (dental chart, audiogram, growth charts
  and the rest, as folds open by default), not shown to a doctor with no specialty section; «المرفقات», as it was. Under the
  card: sick leave and the diet button.
- **End:** «الروشتة والطلبات» with two tabs, «الروشتة» (its empty state starts the first line) and «التحاليل والأشعة»
  (the investigations); «حساب الزيارة» with a receipt icon and the total large in its header, holding «خدمات الزيارة» (the
  section once called «الإجراءات», with «تُحسب في إجمالي الزيارة» under its name), the consumables, the adjustment amount and
  reason, and the total; «المتابعة» with the follow-up.
- **The action bar** (sticky): the save state as a pill (the existing autosave states, nothing new), the visit total, «إعادة
  المحاولة» when a save failed or went stale, pausing the visit with its optional reason, «طباعة التقرير الطبي», and «إنهاء
  الزيارة»; its result or refusal shows in the bar.
- **The bar never hides the page:** the content above it is padded by the bar's measured height, so the last card in
  each column scrolls clear of it (the #332 review found them cut off).
- **The total** in the card and in the bar says «تعذّر تحميل الإجمالي» when the pricing read fails, never 0 (§4).
- **Vitals:** the visit's card and the correction form on a finished visit are both «العلامات الحيوية».

Every user's avatar (the sidebar's user block, the doctors' day on the reception home, the users and doctors lists) is
their uploaded photo when one exists, initials only as the fallback, and follows an upload without a reload. Patients
keep initials. The top bar's switcher shows the clinic's mark, not a person.

Q33a's default-closed sections are replaced on this screen (`PHASE-4.md` Q33a): cards and tabs do not fold, and the folds
that remain start open. The correction form keeps its own rule.

Rejected: unmounting the tabs that are not shown. The prescription and the investigations hold unsaved lines and register
a save that completion runs; unmounting them on a tab switch would drop both.

### 5.2 The daily screens (stage three, first half, `feature/design-v2-ops`)

The queue, the patients list and file, the doctor's patient file, the appointments month and its day drawer, the day
view (and the timeline under a non-practising owner's home), the schedule settings, payments, the collection desk, the
reports and sign-in take the v2 language with no new behaviour. Screenshots at 1366×768 are in `docs/design/stage-3a/`
(`scripts/design/stage-3a-screenshots.mjs`, seeded review data; it also measures horizontal overflow at 1366 and 1024 px).

- **Titles** are `PageHeader`: Cairo bold, an icon, the muted line under it, the actions at the end; each screen keeps its
  heading level.
- **People in lists** are rows or banded tables with initials: the queue and the no-show list, the drawer's bookings,
  the patients list, the payments and reports tables. Doctors in tables get no avatar, since a user's avatar is their
  photo (§5.1) and these rows do not carry one.
- **Statuses** are `StatusPill` everywhere these screens draw one.
- **Figures** (the day view's four, payments' collected and outstanding, the reports' totals) are `StatStrip`s; a failed
  read says it could not load. Payments used to say «no invoices today» when its read failed; it now says it could not load.
- **The patient file** is an identity card above two columns from 1200 px (balance, insurance, WhatsApp, credit, family
  and household beside the appointments and visits tables). Neither patient screen has tabs or attachments: reception's
  file keeps clinical content off by Q18, and the doctor's file is visits and trends.
- **The schedule settings** gain the sticky `ActionBar`. Its primary action is «حفظ الكل», and the unsaved mark shows there
  only, once (#335 review). Each section keeps its own button, now «حفظ القسم», with its test id. Every one of these buttons
  saves the same working week. The collection desk has no bar: it has no save state, and each card commits its own action.
- **Sign-in** is one centred card on the page background with the logo; the photograph panel is gone.
- **Empty states** carry their one action only where the screen already offers it (the queue offers booking to whoever
  may book; the patients book keeps new patient and import); the others have their icon and sentence only.

The day list and the drawer's hours stay lists of person rows rather than tables. Their rows are time slots with a
person inside, and a table would add a column header for every slot without adding anything to read.

### 5.3 The administration screens (stage three, second half, `feature/design-v2-admin`)

«المحاسبة» (dashboard, payments, expenses and categories), «سجل الحضور» (grid, requests, staff and their drawer, the salary
calculator, attendance points), «المخزون» (items, batches, purchase invoices, reports, «شراء»), «المستخدمون» and the person
drawer, «الأطباء», «بياناتي», «إعدادات العيادة», «الخدمات», «حقول تخصصي», patient import, the folded «إدارة العيادة» group,
and the remaining screens: «سجل التدقيق», «رسائل إدارة النظام» with the team conversations, «الكشوف», «مرضاي», «مساعدة», the
notifications panel, the vendor console (its sign-in, clinic list and clinic file), the public booking chat, the staff
attendance page and the component gallery. Screenshots at 1366×768 and 1024 px are in `docs/design/stage-3b/`
(`scripts/design/stage-3b-screenshots.mjs`).

- **Figures** are `StatStrip`s that say they could not load: the profit and loss (four cells, two by two, because a
  negative net does not fit four across), and the stock report's item count and value.
- **People in tables** have avatars. Users get their photo, with initials as the fallback; patients get initials. Staff
  on the timesheet are not users (they have no login), so they get initials. Items, clinics and invoices get an icon
  circle, never initials.
- **Action bars** go only where a long form has a save state: the clinic's letterhead (inside its card) and the purchase
  invoice (inside its drawer, with the one unsaved mark). Screens built from cards that each save on their own (the
  rest of clinic settings, «بياناتي», attendance points) keep their saves; one bar would merge saves that are separate.
- **The folded group's toggle** is an entry with its icon. When the group is closed over the current section, the toggle
  carries the active fill and bar.
- **Left as they were:** print (the payslip, the month sheet, the P&L and stock sheets, the sent sheet, the visit
  documents page), the console's inner panels (already `Card`s), and the recovery-code screen. The sent sheet and the
  visit documents page are what a patient or the PDF printer reads.
- **Stored codes:** the audit log printed an actor's stored role code, and «حقول تخصصي» printed a field's type code. Both
  now show their labels.

## 6. Motion

| Motion | Duration |
|---|---|
| Cards fade and rise 4 px | 150 ms, each card 40 ms after the previous |
| The drawer slides in | 200 ms |
| A section folds | 150 ms |
| Numbers count up | on first load only, 600 ms |

All of it is off under `prefers-reduced-motion: reduce`: the animations are removed by one media query in `index.css`, and
`useCountUp` returns the final number at once. Print is untouched.

## 7. v1, the polish pass of 2026-11-29 (morning)

Still in force except where v2 says otherwise.

- **Density** (§1.1 above): the `--spacing-card-*`, `--spacing-tile-*` and `--spacing-row` tokens, about a third off the
  vertical padding of `Card`, tiles and list rows; the visit screen and the timesheet grid left as they were.
- **Empty states:** eight screens (expenses, inventory items, purchase invoices, «المستخدمون», a visit's attachments,
  attendance requests, patients in a new clinic, schedule exceptions) use `EmptyState` with one sentence and one primary
  action, shown only to someone who may take it. `web-empty-states.spec.ts` fails on a bare-text empty state there.
- **Contrast:** `ink-muted` `#4b5157` and `ink-subtle` `#5a6168`, at least 6.71:1 and 5.24:1 on every surface;
  `web-contrast.spec.ts` sweeps each ink against each surface and soft token. Tile labels are `text-sm`.
- **The admin sidebar:** in the folded group, after «لوحة الإدارة» and «المرضى», three unlabelled separators: people
  («المستخدمون», «الأطباء»); operations («إعدادات المواعيد», «الخدمات», «سجل الحضور», «المخزون»); money and records
  («المحاسبة», «سجل التدقيق», «رسائل إدارة النظام», «إعدادات العيادة»). The group remembers whether it was open, per user.
