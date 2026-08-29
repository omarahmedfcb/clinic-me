# Phase 3 — Reception and the queue

**Status: draft, awaiting rulings.** Nothing in §6 onward is built until §4's questions are answered.

Phase gate, from `ARCHITECTURE.md`: **a real receptionist reaches competence in under ten minutes.**
That is the only acceptance criterion here that is not a test, and it is the one that matters. Every
question in §4 is answered against it.

---

## 1. Scope

The screen a receptionist has open all day, and the state changes that move a patient through it.

- **Check-in and the queue** — `ARRIVED`, `WAITING`, `IN_CONSULTATION`, `COMPLETED`. These four are
  the three statuses that have no endpoints today plus the terminal one that closes them.
- **Walk-in registration** — a patient with no appointment, registered and queued in one flow.
- **No-show marking** — the manual action, the nightly job, and the grace period that already has a
  column (`tenants.no_show_grace_minutes`, default 30).
- **The today dashboard** — the landing screen for reception.

## 2. Out of scope

Visit screen · prescriptions · payments · reports · public booking page · WhatsApp · the AI tool
layer.

**Two boundary calls that are judgement, not omission:**

**`COMPLETE` ships here even though the visit screen does not.** Completing is a queue action — it
is how a patient leaves the queue — and without it the queue only fills. The visit *record* that
Phase 4 writes is a different object; `appointments 1:0..1 visits` already allows an appointment
with no visit row. What ships here is the transition, not the clinical content.

**The dashboard ships without money.** `ARCHITECTURE.md` specifies three figures — today's patients,
today's revenue, outstanding balance — and two of the three need payments, which the founder has put
in Phase 4. See Q10: the honest options are a dashboard with one number, or a dashboard with
non-financial numbers of its own.

---

## 3. What is already true

Worth stating plainly, because it makes this phase much smaller than it looks and because two of
these were built in Phase 2 specifically so this phase would not have to.

| | |
|---|---|
| **The state machine** | `domain/transition.ts` implements all seven events over the complete matrix, including `MARK_WAITING`, `START_CONSULTATION`, `COMPLETE` and `MARK_NO_SHOW`, with the grace period inside it. It is pure, total, and tested. Phase 2 exposed only `CONFIRM` and `CANCEL`. **This phase adds endpoints, not logic.** |
| **The queue timestamps** | `arrived_at`, `waiting_started_at`, `consultation_started_at`, `consultation_ended_at` all exist on `appointments`. |
| **The grace period** | `tenants.no_show_grace_minutes INT DEFAULT 30`. |
| **The walk-in source** | `AppointmentSource.WALK_IN` exists. `ARCHITECTURE.md`: "a walk-in still creates an appointment row, so every visit has an appointment. This keeps the queue model uniform." |
| **History** | `appointment_events` is append-only (D5) and already records `from_status`/`to_status`/`actor_user_id`. Every queue action writes one. |
| **The non-human actor** | `system_actor_id()` exists as a real seeded row that cannot log in. The nightly job has an actor without inventing one. |
| **Status colours** | Ruled 2026-08-29, `PHASE-2.md` §17. `ARRIVED`, `WAITING` and `IN_CONSULTATION` are already coloured and already unreachable — this phase is what makes them reachable. |
| **Permissions** | `appointments.write` is FULL for OWNER, ADMIN, DOCTOR and RECEPTIONIST, which matches `ARCHITECTURE.md`'s "Check-in / queue actions ✓ ✓ ✓ ✓". Q13 asks whether queue actions should share that permission or get their own. |

**One contradiction to settle before code.** `ARCHITECTURE.md` §Realtime says "Server-Sent Events —
Queue board only needs server→client push." `CLAUDE.md` locks "Polling (15s). **Not** SSE or
WebSocket in V1", and `ARCHITECTURE.md`'s own Reception row says "Polling every 15s, not SSE". Two
of the three agree; the stale line is the locked-decisions table at the top of the architecture
document, which is the one people read first. Q1 settles the interval; the document gets corrected
either way.

---

## 4. Open questions — ruling needed

Fifteen. The two the founder named are Q1 and Q2 and they are first.

### Q1. What refreshes the queue, and how often?

**The question as asked:** we chose 15s polling for notifications; a queue may need something
different, and if it does, say why rather than inheriting.

It does need something different, in one direction only: **faster, and only while the tab is
visible.**

The reasoning is about what each screen costs when it is stale. A stale notification bell is a
number that lags — mildly annoying. A stale queue is *wrong in a way that causes a mistake*: two
receptionists call the same patient, or reception calls a patient the doctor already started. The
queue is also the screen with the highest chance of two people acting at once, because it is the
one everybody has open.

Against that, the cost of polling is real but small: `GET /queue/today` is one indexed query on
`(tenant_id, scheduled_start, status)` — an index that already exists — returning perhaps thirty
rows. A clinic has one to four staff with the tab open.

So I propose **5 seconds while the document is visible, paused entirely when hidden**, rather than
15. Concretely:

- `document.visibilityState === "hidden"` stops the timer. A backgrounded tab overnight should cost
  nothing at all, and today it would poll 5,760 times.
- One immediate refetch on becoming visible again, so returning to the tab is never stale.
- The interval is a named constant next to the notification one, with both spelled out, so the
  difference is visibly a decision rather than a typo.

**What I am *not* proposing, and why.** SSE would be the technically correct answer and I am not
proposing it: `CLAUDE.md` locks polling for V1, the deciding factor is that SSE through the deployed
reverse proxy is unproven and this phase's gate is a receptionist's first ten minutes, not latency.
If 5s ever proves insufficient, that is a measurement worth having before spending SSE's complexity
— the same reasoning `PHASE-2.md` §16 used for notifications.

**Ruling needed:** 5s visible / paused hidden, or inherit 15s, or something else.

### Q2. Two clients holding different ideas of the queue order

**The question as asked:** a doctor completing while reception checks someone in. That is the
appointments race in a different shape, and it should be named now.

It is genuinely a different shape, and the difference decides the fix.

The booking race is a **conflict over one resource**: two clients want the same slot and exactly one
may win. The database arbitrates it with `no_double_booking`, and the loser gets a 409.

The queue race is **two clients editing different rows of a shared list**. Reception checks in
patient A while the doctor completes patient B. Both should succeed — there is no conflict. What
breaks is only the *view*: each client rendered from a snapshot taken before the other's write, so
for up to one poll interval they disagree about the list.

That distinction matters because it rules out the obvious fix. There is no "queue version" to
compare, because there is no single queue object being edited — and inventing one would manufacture
conflicts between actions that do not actually conflict, so reception would get spurious "the queue
changed, reload" errors while doing nothing wrong.

The real risk is not the divergent view; it is the **stale action taken from it**. Reception's
screen shows patient B as `WAITING`; the doctor has already started them; reception clicks *start
consultation* on B. Today that is caught — `START_CONSULTATION` is illegal from `IN_CONSULTATION`,
so `transition()` refuses. The refusal is correct and the message is wrong: "that is not legal from
IN_CONSULTATION" is a developer's sentence, and reception has no idea what happened.

So I propose **three layers, no locking:**

1. **Send the expected status with every queue action.** `PATCH /queue/:id` carries
   `expectedStatus`. If the row has moved on, refuse with `QUEUE_MOVED_ON` and return the current
   status. This is a compare-and-set on one row, not a lock, and it converts a silent wrong action
   into a specific one. It also closes a case the state machine alone cannot: `ARRIVED → WAITING`
   applied twice by two clients is legal both times, and without a compare-and-set the second one
   silently overwrites the first one's timestamp.
2. **Say what happened, in the receptionist's language.** `QUEUE_MOVED_ON` renders as "Dr Hisham
   already started this patient" — the actor and the new state, from the `appointment_events` row —
   not as a transition refusal. Then refresh.
3. **Refresh after every mutation**, not just on the timer, so the window in which a screen is stale
   is bounded by one request rather than by one poll.

**What this deliberately does not do:** no row locking, no queue-level version, no disabling of
buttons while a poll is in flight. All three trade a real cost for a race that resolves itself in
five seconds and is already caught at the boundary.

**Ruling needed:** compare-and-set with `expectedStatus`, or accept last-write-wins and rely on the
state machine alone.

### Q3. What orders the queue?

Scheduled time and arrival time disagree constantly — a patient booked for 10:00 who arrives at 9:30
against one booked for 9:45 who arrives at 10:10 — and walk-ins have no meaningful scheduled time at
all.

**Proposal: arrival time (`arrived_at`), ascending, for everyone in the queue.** The queue is a
physical fact about a waiting room, and a patient who has been sitting there for forty minutes
watching later arrivals go in will not accept "your appointment was later". Scheduled time already
governs the day view, which is the screen for *planning*; the queue is the screen for *now*.

This makes walk-ins uniform rather than special: they enter at their arrival time like anyone else.

**Risk I want ruled on rather than absorbed:** it means a punctual patient can be seen after a late
one who happened to arrive first. Some clinics will want the opposite. If that is a real objection,
the alternative is `ORDER BY scheduled_start` with walk-ins sorted by arrival among their peers,
which is more "fair" by the appointment book and less fair by the waiting room.

### Q4. Does a walk-in occupy a slot?

A walk-in arrives at 11:20 and there is nothing free until 12:00. Three options:

1. **Book into the next free slot.** Honest, but tells a patient standing in front of you to come
   back in forty minutes when the doctor may well have a gap.
2. **Create the appointment at the current time with `allow_overlap = true`.** The overlap machinery
   already exists — `allow_overlap`, `overlap_authorised_by_user_id`, `overlap_reason` — and
   `engineOccupies` already treats an authorised overlap as taken.
3. Create the appointment with no scheduled time. Rejected: `scheduled_start` is `NOT NULL` and the
   day view, the slot engine and the exclusion constraint all assume it.

**Proposal: (2), with the walk-in itself as the authorisation reason.** It matches what a clinic
actually does, it reuses machinery built and tested in Phase 2, and it leaves an audit trail naming
who let the patient in. `scheduled_start` is the check-in instant, `scheduled_end` that plus the
service duration.

**Consequence to accept explicitly:** every walk-in is an authorised overlap, so overlaps stop being
rare. If overlap is ever surfaced as an exception report, walk-ins will dominate it and should
probably be excluded by source.

### Q5. What is the minimum to register a walk-in?

`ARCHITECTURE.md` already rules the fields nullable — "a walk-in registration will not have a date
of birth, and a required field means staff invent one" (founder, 21 Aug 2026).

**Proposal: name and phone, nothing else.** Phone stays required because it is the deduplication key
and the WhatsApp channel later depends on it; everything else is optional and editable afterwards.
The flow searches existing patients first and offers *create new* only after a search — which is how
the Phase 2 patient search already behaves.

**Open sub-question:** what about a patient with genuinely no phone — a child, an elderly parent
brought in by family? Options: allow null phone (weakens dedup), or record the accompanying person's
phone (two patients then share a number, which the schema permits since phone is not unique).

### Q6. Is `ARRIVED → WAITING` a separate action?

The state machine has both, and `MARK_WAITING` is legal only from `ARRIVED`. But a receptionist
checking someone in and then clicking a second button to say they are waiting is two actions for one
event, and the phase gate is ten minutes to competence.

**Proposal: one button, two writes.** Check-in performs `ARRIVE` then `MARK_WAITING` in the same
transaction, writing both timestamps and both event rows. The distinction is preserved in the data —
`arrived_at` and `waiting_started_at` differ where it matters — and `ARRIVED` stays a real state for
the case Q7 raises.

**Alternative worth considering:** keep them separate but make `ARRIVED` mean "checked in, not yet
in the waiting area" — useful only if a clinic has a distinct arrival desk. I do not think Egyptian
single-doctor clinics do.

### Q7. Should `IN_CONSULTATION` be exclusive per doctor?

One doctor cannot see two patients at once. Should the system enforce that starting a consultation
requires the doctor's previous one to be completed?

**Proposal: enforce it, as a refusal rather than a constraint.** `START_CONSULTATION` refuses with
`DOCTOR_ALREADY_CONSULTING` if that doctor has another `IN_CONSULTATION` appointment. Not a database
constraint, because a partial unique index on `(doctor_id) WHERE status = 'IN_CONSULTATION'` would
also block the legitimate correction case — reception started the wrong patient and needs to fix it.

**Against:** it is one more way to be told no. A clinic where the doctor genuinely overlaps (a quick
dressing change while a consultation runs) would find it wrong.

### Q8. Is the no-show job automatic, or does it propose?

This is the question I am least comfortable answering alone, because it is irreversible in the way
that matters: `NO_SHOW` is terminal, and it **releases the slot** — `constraintOccupies` treats it
as free. An appointment auto-marked `NO_SHOW` can have its time taken by someone else, and there is
no transition back.

The failure case is ordinary, not exotic: the doctor is running ninety minutes late, the patient is
sitting in the waiting room, and the grace period elapsed an hour ago measured from
`scheduled_start`. Marking that patient absent is not merely wrong, it is wrong in front of them.

**Proposal: the job proposes, a human disposes.** The nightly job marks nothing. It produces a list
— "these five appointments passed their grace period and were never checked in" — which reception
confirms in one action. Only `MARK_NO_SHOW` from a human writes the terminal status.

**The alternative** is to make the job automatic but measure the grace period from something better
than `scheduled_start` (Q9), and to run it only at end of day when the answer is no longer in doubt.
That is defensible and I would accept it if ruled, but it still marks patients absent without anyone
looking.

### Q9. What is the grace period measured from?

Today `transition()` measures it from `scheduled_start`, which is right for the manual action and
wrong for a clinic running late — see Q8.

**Options:**

1. `scheduled_start + grace` — current behaviour, simple, wrong when the doctor is behind.
2. `max(scheduled_start, the doctor's last consultation_ended_at) + grace` — "you are absent only
   once we were actually ready for you". Correct, and needs a query the pure function cannot do, so
   the reference instant must be computed by the caller and passed in — which the function's
   signature already supports, since `now` and `scheduledStart` are both parameters.
3. End of the session only.

**Proposal: (2), with the caller computing the reference and passing it.** It keeps `domain/` pure
and puts the fairness where the patient experiences it. Note that this changes nothing about the
function's shape — only which instant the caller supplies.

### Q10. What is on the today dashboard?

`ARCHITECTURE.md` names three figures, two of which need payments. With payments in Phase 4 the
options are:

1. **One number** — today's patients — and the rest in Phase 4. Honest and thin.
2. **Different numbers that Phase 3 can actually answer**: patients booked today, checked in, still
   waiting, completed, and the current longest wait. All are derivable from the queue.
3. Defer the dashboard to Phase 4 and ship only the queue.

**Proposal: (2).** These are the numbers a receptionist is asked for by name — "how many left?",
"how long has he been waiting?" — and they need nothing this phase is not already building. The
financial figures join them in Phase 4 rather than the screen waiting for them.

**Flag:** this diverges from `ARCHITECTURE.md`'s "three figures" line, which should be updated
rather than quietly contradicted.

### Q11. Is the queue per doctor or per clinic?

A two-doctor clinic has one waiting room and two queues in it.

**Proposal: one screen, grouped by doctor, with an all-doctors view as the default.** Reception
works the room, not a doctor. A doctor's own screen filters to themselves — the same `own` scoping
already proven in `schedules-own-scope.integration.spec.ts`.

### Q12. What does "today" mean for a cross-midnight session?

Phase 2 ruled that a session beginning Thursday 22:00 and ending 02:00 belongs to Thursday (Q8
there). The queue must agree, or a patient seen at 00:30 vanishes from the screen they are standing
in front of.

**Proposal: the queue's day is the session's day, reusing `describeDay()`'s notion rather than
`date_trunc('day', scheduled_start)`.** Stated as a rule here so it is not rediscovered: **the queue
and the day view answer "which day is this appointment on" with the same code.**

### Q13. Do queue actions need their own permission?

Today they would fall under `appointments.write`, which is FULL for all four human roles and matches
`ARCHITECTURE.md`'s check-in row.

**Proposal: reuse `appointments.write`; do not add a permission.** Adding `queue.act` with an
identical matrix would be a distinction with no difference, and the permission matrix is checked by
a conformance test that would then have one more row to keep true. If a clinic ever wants a
receptionist who books but cannot check in, that is the moment to split it.

### Q14. Does the nightly job need BullMQ, and is that a new dependency?

`CLAUDE.md` locks "Jobs | BullMQ + Redis" — but **neither is installed and no Redis is running.**
This phase is the first to need a scheduled job, so it pays that setup cost.

Under `Ask before → adding a dependency`, flagging rather than assuming. **Proposal:** if Q8 is
ruled as *propose, not act*, the job is a read that produces a list, and it does not need a queue
system at all — it can be a query the dashboard runs. **BullMQ and Redis are then not needed in
Phase 3**, and arrive with WhatsApp, which is what actually needs a durable retrying queue. If Q8 is
ruled automatic, a real scheduler is required and BullMQ + Redis + `docker-compose` + `SETUP.md` +
`DEPLOY.md` all come with it.

### Q15. Can a completed appointment be re-opened?

Reception completes the wrong patient. `COMPLETED` is terminal and `transition()` refuses every
event out of it; `ARCHITECTURE.md` says re-opening is "an admin action that writes a
`visit_revisions` row" — but `visits` is Phase 4, so that row has nothing to attach to yet.

**Proposal: no re-open in Phase 3.** The correction is an `appointment_events` row of type
`NOTE_ADDED` recording the mistake, and the patient is re-queued as a walk-in. Ugly, honest, and it
does not invent a mechanism that Phase 4 will replace.

---

## 5. Schema changes

**Provisional, and deliberately near-empty.** Phase 1 built the whole schema, so most of what this
phase needs exists (§3). The only changes I can currently justify:

| Change | Why | Depends on |
|---|---|---|
| Possibly none | The queue filters by tenant, doctor and status. `appointments (tenant_id, doctor_id, scheduled_start)` already covers the first two as a prefix, so it may serve this query with a filter on status. **Measure with `EXPLAIN` against seeded data before adding anything — an index nobody measured is cargo, and this one may not be needed at all.** | — |
| `appointment_events.event_type` gains `QUEUE_ACTION`? | Or queue moves keep using `STATUS_CHANGED`, which already carries `from_status`/`to_status`. | Probably unnecessary; leaning no |
| Nothing for walk-ins | `WALK_IN` and the overlap columns exist | Q4 |
| Nothing for no-show | `no_show_grace_minutes` exists | Q8, Q9 |

**If Q8 is ruled automatic**, add a `no_show_swept_at` column or equivalent so a re-run cannot
double-mark, plus whatever BullMQ's tables need.

**If Q2 is ruled compare-and-set**, nothing is added: `expectedStatus` is a request field checked
inside the existing transaction.

---

## 6. Endpoints — provisional

Same two-caller rule as Phases 1 and 2: **the service is the interface, the controller is mapping
only.** Every one of these is called by an HTTP controller today and the AI tool layer later, so
refusals are values with machine-readable reasons, never framework exceptions.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/queue/today` | The whole screen in one request. Q11 decides grouping, Q12 decides "today" |
| `PATCH` | `/queue/:id/check-in` | `ARRIVE` (+ `MARK_WAITING`, Q6) |
| `PATCH` | `/queue/:id/start` | `START_CONSULTATION`; Q7 decides exclusivity |
| `PATCH` | `/queue/:id/complete` | `COMPLETE` |
| `PATCH` | `/queue/:id/no-show` | `MARK_NO_SHOW`; grace enforced in `transition()` |
| `POST` | `/walk-ins` | Register-or-find patient, create appointment, check in — one transaction |
| `GET` | `/dashboard/today` | Q10 decides the figures |
| `GET` | `/no-shows/pending` | Only if Q8 is ruled *propose* |

Every mutating endpoint takes `expectedStatus` if Q2 is ruled compare-and-set. Every one returns
**404, not 403**, for a cross-tenant id.

---

## 7. Definition of Done — provisional

- [ ] Every queue transition reachable from the UI, and every one **refused** correctly — the full
      matrix exercised through the endpoints, not only through `transition()`
- [ ] `transition()` unchanged, or every change to it justified here. This phase adds endpoints; if
      it is rewriting the state machine, something is wrong
- [ ] Compare-and-set proven under concurrency (if Q2 ruled so): two clients acting on the same row,
      exactly one winner, the loser told *what happened* and not "illegal transition" — same shape
      as `booking-concurrency.integration.spec.ts`, and stable over three consecutive runs
- [ ] A walk-in creates patient + appointment + check-in **in one transaction**, and a failure at
      any step leaves no orphan patient
- [ ] No-show cannot be applied before the grace period — asserted at the boundary, including the
      Q9 reference instant
- [ ] A no-show releases its slot and that slot is immediately bookable — asserted, because it is a
      consequence people forget
- [ ] Queue "today" agrees with the day view for a cross-midnight session — the same Thursday-night
      clinic, asserted in both places
- [ ] Polling pauses on a hidden tab, proven by counting requests rather than by reading the code
- [ ] A doctor sees only their own queue — 404 and *indistinguishable* from a nonexistent id, the
      standard already set in Phase 2
- [ ] Seed produces a queue in a reviewable state for both tenants, **with different counts per
      tenant**, including at least one walk-in and one past-grace no-show candidate
- [ ] Arabic and English complete — enforced by the completeness test, which now fails on a missing
      English string
- [ ] Every new colour utility names a real token — enforced by `web-colour-tokens.spec.ts`
- [ ] Every guard added in this phase proven by breaking what it guards, contrast recorded
- [ ] `docs/SETUP.md` and `docs/DEPLOY.md` updated **if** Q14 brings Redis
- [ ] `ARCHITECTURE.md` corrected: the SSE line in the locked-decisions table (§3), and the three
      dashboard figures (Q10)
- [ ] CI green on the branch before the PR opens
- [ ] **The gate: a real receptionist reaches competence in under ten minutes.** Measured with a
      person who has not seen the system, not asserted

---

## 8. Checkpoints

The Phase 2 order, which worked: correctness proven by tests before anything reaches the founder's
eyes, so his hours go where only his eyes will do.

1. **This document, ruled** — §4's fifteen answered → **checkpoint**
2. **Schema** — if §5 turns out to be non-empty; the migration read before it runs → **checkpoint**
3. **Queue service + transitions + concurrency tests** — no HTTP, no UI → **checkpoint**
4. **Endpoints + tenant-isolation and permission tests** → **checkpoint**
5. **The queue screen** → **checkpoint** (founder's visual review)
6. **Walk-in registration** → **checkpoint**
7. **The today dashboard** → **checkpoint**

Frontend one screen at a time, per the standing preference. Steps 5–7 are three separate reviews,
not one.

---

## 9. What I am most likely to have got wrong

Stated because a flagged question costs five minutes.

- **Q8 is the one to read hardest.** Auto-marking a waiting patient absent is the kind of error that
  loses a clinic, and it is invisible in testing because test data never sits in a waiting room.
- **Q3 (arrival order) is a clinic-culture question, not a technical one.** I have argued it from a
  waiting room I have not stood in.
- **Q1's 5 seconds is a guess with a rationale, not a measurement.** It should be revisited once
  there is a real clinic and a real network.
- The estimate in `ARCHITECTURE.md` is 2–3 weeks. Given §3 — the state machine, the timestamps and
  the grace column all already built — this may be smaller. That is only true if §4 comes back
  without a surprise, and Q8 and Q14 are the two that could change the shape.
