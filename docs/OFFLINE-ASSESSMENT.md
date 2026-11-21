# Offline mode — assessment

**Decided 2026-11-21: no offline mode in this release.** The founder accepted §6's recommendation. The two-day
resilience work (a connection-lost banner, unsaved text kept in memory and retried, a printable list of the day's
patients) is built after the attendance, inventory and expenses designs are approved. This document stays as the record
of what each tier would cost.

Status: assessment, kept as the record. No code.

This asks whether the app can keep working with no internet, screen by screen, and what that costs in three tiers:
- **T1:** a read-only cache of today's queue and patient files.
- **T2:** queued visit and prescription writes, replayed through the server's own permission and RLS checks.
- **T3:** full offline booking.

It ends with a recommendation for this release, and an answer on whether inventory should sit on an offline layer.

---

## 1. Where the app stands today

- **No service worker, no IndexedDB, no PWA.** Offline was cut from the pilot (ARCHITECTURE.md, "Cut from the pilot":
  *"PWA offline … neither affects paper displacement"*). The pilot depends on the assumption *"reception has a desktop or
  tablet with reliable internet during clinic hours"* (ARCHITECTURE.md §19). DEPLOY.md adds the reason it was not
  simply switched on: *"a service worker can serve stale application code, which in a clinical system is a design
  decision rather than a plugin default."*
- **Sessions:** an access token lasts 15 minutes; the refresh cookie lasts 30 days with «تذكرني», else the browser
  session. Every request needs a token the server will still honour.
- **Every write is checked on the server.** Each one passes:
  - the permission guard (the role's matrix, practising grants, `OWN` scoping);
  - the branch enforcement;
  - RLS on `app.current_tenant_id`;
  - the DTO whitelist;
  - the visit's state rules (a completed visit refuses `visits.write`).
- **Writes carry no idempotency key.** A request sent twice is processed twice, unless a database constraint happens to
  refuse it. Bookings are protected by the exclusion constraint; most writes are not.
- **Audit time is the server's `now()`,** stamped by the audit trigger in the writing transaction. There is no
  client-recorded time anywhere, and the clinic's clock is the server's clock read in `tenants.timezone`.
- **Clinical content reaches only doctors' browsers,** through separate endpoints and DTOs. A reception browser never
  receives it. That matters most for what a cache may hold: a cache built from the same responses inherits the boundary.

## 2. Screen by screen

"Tier" is the lowest tier at which the screen does something useful offline. "Never" means it should refuse offline
whatever is built, and says so plainly.

| Screen | Offline value | Tier | Notes |
|---|---|---|---|
| Login, refresh | — | Never | needs the server by definition. An already signed-in session can keep its cache (T1) |
| Home (desk, doctor, owner) | low | T1 | today's counts from the cached queue; owner figures are reports, which stay online |
| Queue («قائمة الانتظار») | **high** | T1 read, T2 status moves | reading today's list is the core need. Calling in, done and no-show change the shared board and other desks' views: T2 at the earliest, with conflicts (§5) |
| Day view | high | T1 | today only; other days stay online |
| Appointments (month book) | medium | T3 | reading other days means caching every doctor's month; booking is T3 |
| Booking dialog | high when it happens | T3 | §6 |
| Patients list, search | medium | T1 (today's patients only) | searching the whole book offline means caching the whole book on a reception PC. Not proposed |
| Patient detail | high | T1 | today's patients: identity, phone, balance, allergies (desk fields only for reception) |
| Visit (draft) | **high** | T1 read, T2 write | the doctor's screen. Reading the history is T1; writing the note and prescription is T2 |
| Visit completion | high | Never offline | completion numbers the invoice, notifies the desk, sends WhatsApp and (with inventory) moves stock. It waits for the connection |
| Consultations, my patients | medium | T1 | today's list |
| Attachments (upload, view) | medium | T1 view of cached only, upload never | files are large, and patient scans cached on a phone are the worst exposure on this list |
| Printing (prescription, sheets, sick leave) | high | T1 for a cached visit | printing from cached data works; a QR or document link that needs the server shows «يُطبع بعد عودة الاتصال» |
| Desk, charges, payments | high for the desk | Never in T1–T3 | receipt numbers are allocated by a database trigger, per branch, in sequence. An offline receipt cannot carry its number, and a receipt is a financial record |
| Reports | low | Never | aggregates over everything |
| Schedules, doctors, services, staff, settings, section templates | low | Never | admin configuration; nobody configures during an outage |
| Audit log, messages (operator inbox), notifications | low | Never | server-side by nature; the bell shows «غير متصل» |
| Help, my details | low | T1 (help only) | static |
| Attendance (proposed) | medium | T2 at best | check-in time must be the server's (ATTENDANCE-DESIGN §2); offline it would need the device clock |
| Inventory (proposed) | low | Never | stock moves at completion, which is online |

## 3. T1 — a read-only cache of today's queue and patient files

**What it does.** The app shell is cached by a service worker. While online, today's queue, today's day view and the
patient files of today's patients are kept fresh in IndexedDB on every poll. That means the same DTOs the role already
receives: a doctor's cache holds clinical content, a reception cache never does. With no connection, those screens read
the cache under a fixed banner: «غير متصل — البيانات حتى ١٠:٤٢، لا يمكن الحفظ». Every write control is disabled.

**Conflict rules.** None: nothing is written. Staleness is the only hazard, and the banner names the time of the last
refresh on every screen.

**Protecting patient data on the device.**
- The cache holds **today only**, and is purged at the clinic day's end, at logout, and when the membership changes.
- It is partitioned per user and membership, so two people on one reception PC never see each other's cache.
- It is encrypted with a WebCrypto AES-GCM key that cannot be exported, held in IndexedDB.
- **Stated plainly:** that protects the data against copying the files, not against someone using the same unlocked
  browser profile. The real protections are the short horizon and what the role receives.
- A doctor's phone holding today's clinical notes is the real exposure. That needs the founder's ruling, and a
  device-lock requirement in the clinic's onboarding (§9 Q2).
- Attachments are never cached in T1.

**Audit timestamps.** Unchanged, because nothing is written. Reads are not audited today, and break-glass is not
available offline.

**Stale code.** The service worker serves the shell from cache only while offline. Online, it checks the deployed
commit (`/platform/build` already exists, and the web build carries `VITE_BUILD_COMMIT`) and reloads on a mismatch.
That is DEPLOY.md's objection, answered by a check rather than a plugin default.

**Tests that must gain an offline arm.**
- `clinical-leak-guard`: the reception cache, read back from IndexedDB, holds none of the sweep's clinical content.
- `draft-privacy`: another doctor's draft never reaches this doctor's cache.
- `refresh-tokens`: logout and revocation purge the cache.
- `QueuePage.spec`, `HomePage.spec`, `VisitDraftScreen` specs: the banner, the disabled writes, the time.
- A new Playwright e2e using `context.setOffline(true)` on the queue, the visit and the patient file.

**Estimate.**

| Part | Days |
|---|---|
| Service worker, shell caching, commit check | 2.5 |
| Encrypted per-user store, daily purge, logout purge | 3 |
| The three screens reading through it, banner, disabled writes | 3 |
| Offline arms and the e2e | 2.5 |
| Preview, review | 1.5 |
| **Total** | **12.5 days** |

It also needs a dependency decision: a service-worker library (Workbox) or about a day more to write one by hand.

**Risks.**
- A stale screen read as current: the banner is the only defence.
- Clinical data on phones.
- A service-worker bug that serves old code to everyone: the commit check is the defence, and it needs its own tests.

## 4. T2 — queued writes for visit and prescription, replayed through the server

**What it does.** On top of T1, a doctor can keep writing an open visit's draft and its prescription with no connection.
Each save goes into an outbox in the encrypted store. When the connection returns, the outbox replays **through the same
endpoints**, in order, so every guard, branch check, RLS policy and visit-state rule runs exactly as for a live save.
Nothing is written by any side path.

**What the server must gain first.**
- **Idempotency.** Each queued write carries a client operation id. A table records ids already applied, so a replay
  interrupted halfway and resent applies once. Today nothing would stop a double apply.
- **Revisions on the draft and the prescription.** Each section and the prescription carry a revision number. A write
  names the revision it was based on, and the server refuses a stale one.

**Conflict rules.**
- **Never merge clinical text automatically.** Clinical text is stored byte-identical; it is never normalised, and
  never merged.
- A replay whose base revision is stale (the doctor also edited the visit on another device) is refused. The doctor
  sees both versions side by side and chooses or retypes. Nothing is lost: the refused write stays in the outbox until
  the doctor resolves it.
- A visit completed while the write was queued: the replay is refused, because a completed visit is a record. The text
  becomes a visit addendum the doctor can send deliberately, or discard.
- A membership suspended, a role changed or a branch removed while offline: the replay is refused by the same guards.
  The doctor is told in words, and the queued text stays on the device until they copy it or discard it. Silently
  dropping a doctor's note is the one outcome this tier must never have.
- A refresh cookie expired during the outage: the doctor signs in again, the outbox survives (it is the user's), and
  it replays after sign-in.
- **Completion stays online** (§2).

**Protecting patient data on the device.** T1's, plus the outbox: unsent clinical text lives on the device until
replayed. The store is the same encrypted, per-user one. The outbox is never purged automatically while it holds unsent
writes, because purging would destroy a record; its presence blocks logout with a warning instead.

**Audit timestamps and the clinic clock.**
- The audit row keeps the server's `now()`. That is the truth of when the record entered the system, and it stays the
  ordering key.
- Each replayed write also carries `client_recorded_at`, with the device's offset from the server measured at the last
  successful request before the outage (the API's `Date` header against the device's clock). The server stores both,
  plus the adjusted time (client time corrected by that offset), in the entity row and in the audit row.
- Screens show «كُتب ١٠:١٥ (أثناء انقطاع الاتصال)» using the adjusted time in the clinic's zone. A device whose offset was
  never measured shows its time marked «توقيت الجهاز».
- A device clock is never the only time recorded.

**Tests that must gain an offline arm.**
- Everything in T1.
- `visit-draft` and `visit-orders`: replay applies once, a stale revision is refused, replay after completion is refused.
- `draft-privacy`.
- `visit-completion`: completion is refused while any outbox write is unreplayed.
- `audit-chain-http`: a replayed write's audit row carries both times.
- `branch-enforcement` and `tenant-rls-coverage`: a replay for a branch or tenant the user lost is refused, with 404 not
  403.
- `refresh-tokens`: replay after re-login.
- The e2e: write offline, reconnect, see it saved once; conflict from a second device.

**Estimate on top of T1.**

| Part | Days |
|---|---|
| Idempotency store and interceptor | 2 |
| Revisions and stale refusal on the draft sections and the prescription | 4 |
| Outbox, replay, conflict and refused-write screens | 5 |
| Client time, offset and display | 1.5 |
| Offline arms and e2e | 4 |
| Preview, review | 2.5 |
| **Subtotal** | **19 days** |
| **With T1** | **31.5 days** |

**Risks.**
- The revision model touches every visit section, including the specialty records (R1–R4). Each gains a revision, or
  is excluded from offline writes.
- A doctor who never reconnects, or whose phone is lost, takes the unsent notes with them.
- Two devices for one doctor (phone and desk) is the normal case, not an edge case, so conflicts will be routine.

## 5. T3 — full offline booking

**What it does.** Reception books, reschedules and cancels with no connection, and the queue's status moves work
offline. The slot engine is pure (`modules/appointments/domain/` has no I/O), so it could run in the browser. But it
needs every doctor's schedule, exceptions, services, durations and existing appointments for the horizon, cached on the
reception PC.

**Conflict rules: the server always wins, and that is the problem.**
- While reception is offline, the WhatsApp bot, another desk, or a second branch keeps booking on the server. A replayed
  booking that collides is refused by the exclusion constraint. By then, the patient standing at the desk has been told
  a time.
- Every offline booking must therefore be **provisional**: printed and said as «حجز مبدئي». It is confirmed or moved on
  replay, and the patient is told the outcome later, by WhatsApp or a call.
- Queue moves made offline collide with the doctor's own moves: two people calling patients in from a stale board.
- Payments stay online: receipt numbers are sequential per branch and allocated by the database, so an offline payment
  could be taken only as a note to enter later. That is paper again.

**Protecting patient data on the device.** T1's, widened to every booked patient over the cached horizon, which is far
more personal data on a shared PC.

**Audit timestamps.** As T2, for bookings. Booking order is a fairness question: who asked first. The server order of
replay decides it, not the device time, and that must be ruled.

**Tests that must gain an offline arm.**
- Everything in T2.
- `booking-concurrency`: offline against online on the same slot.
- `queue`, `queue-endpoints`, `queue-visit-status`, `practising-owner-queue`.
- The slot engine's specs, run in the browser build.
- The bot's booking acceptance checks against a replayed collision.

**Estimate on top of T2.**

| Part | Days |
|---|---|
| Horizon cache and the slot engine in the browser | 5 |
| Provisional bookings, confirmation and move on replay, patient notices | 7 |
| Queue moves offline and their conflicts | 5 |
| Tests | 6 |
| Preview, review | 3 |
| **Subtotal** | **26 days** |
| **With T1 and T2** | **about 57.5 days** |

**Risks.** The highest of the three. It reintroduces double booking, which the system exists to remove, and moves the
failure from the software onto the patient at the desk.

## 6. Recommendation

**None for this release.** The evidence:
- The pilot's stated assumption is reliable internet during clinic hours, and nothing in the repository records an
  outage that broke a clinic day.
- T1 alone is 12.5 days and puts clinical notes on phones.
- T2 is a month.
- Each tier adds a class of failure (stale reads, lost notes, double bookings) that the online app cannot have.

**What I would build instead, about 2 days, and only if the founder wants something now:**
- a connection-lost banner on every screen;
- a save that, failing for want of a connection, keeps the doctor's unsaved text **in memory** and retries, rather than
  losing it, with nothing written to disk;
- a printed «قائمة اليوم» from the queue at the start of the day, which reception can work from on paper.

That is not an offline mode. It is the honest form of "nothing is lost when the line drops for five minutes". If outages
then prove frequent, T1 follows with that evidence.

**As built (2026-11-21), and why it took more than the 2 days above.** "No duplicate writes" cannot be met by the client
alone: a request that fails at the network level may or may not have reached the server, and resending a POST (a
payment, a booking) would apply it twice. So the resilience PR carries the idempotency half of T2's server work:
- `idempotent_requests`, with the global `IdempotencyInterceptor`: a write resent with the key of an attempt that already
  ran is answered with that attempt's response. Keys live a day; an attempt unfinished after a minute may run again.
- `authFetch` gives every write one key, and on a network failure keeps it waiting in memory, in order, resent when
  `/api/health` answers.
- The visit autosaver sends one save at a time, so a save made during the outage never carries a stale revision.
- A refresh that fails for want of a line no longer ends the session.
- The banner is `NetworkBanner`, and the day list is `DayListSheet`.

Estimated at 4 days when the PR started. Nothing is written to disk by this work. The visit draft store's existing local
copy (Q17) is unchanged.

**Should inventory be built on an offline layer first? No.** Inventory moves stock inside visit completion, which stays
online at every tier, and its counts are only right if every movement passes the server exactly once. Building it online
loses nothing later: its movements are already exactly-once by a database key per visit and item, which is the property
a future replay would need.

## 7. Questions for the founder

1. **No offline mode in this release, and the 2-day connection-loss work instead?** Or T1 now?
2. **If T1 or above:** may today's clinical notes sit, encrypted, on a doctor's phone, with a device lock required by the
   clinic's onboarding?
3. **A service-worker dependency** (Workbox) if T1 goes ahead, or written by hand (about 1 day more)?
4. **Is there evidence of outages at the pilot clinic** (how often, how long)? The tier worth building depends on it,
   and it is a question for the pilot doctor.
