# Phase 4 — the visit screen, prescriptions, and attachments

**Draft for ruling.** Nothing here is built. The questions in §4 are the deliverable; the rest is
context for answering them in one pass.

---

## 1. What this phase is

The first phase in which **clinical content is created**. Everything before it moved patients
around a board; this one writes what happened to them.

Three things, in this order:

| | |
|---|---|
| **The visit screen** | The doctor's screen. Complaint, history, examination, diagnosis, plan, notes, follow-up. Reached from the queue when a patient is `IN_CONSULTATION` |
| **Prescriptions** | Written by the doctor during the visit, printable, and — via `prescription_access_tokens`, which already exists — shareable with the patient without a login |
| **Attachments** | Lab results, scans, photographs. Uploaded against a patient and optionally a visit |

**Payments are out of scope**, by founder ruling, and stay out. Phase 3 already reads
`remaining_minor` for display; recording, adjusting, discounting and refunding are not here.

### The assumption the whole phase rests on

**The doctor has validated that he will type notes during the consultation and write prescriptions
himself.** That is not a small preference — it is load-bearing, and if it is wrong the screen is
wrong rather than merely awkward. A doctor who dictates to reception afterwards needs a completely
different product: a transcription queue, not a consultation screen.

So the screen is designed for **someone typing while a patient sits opposite them**, and that
phrase should be read as a constraint rather than a mood. It implies, concretely:

- attention is divided and the typing is interrupted constantly;
- the doctor will not click "save" — not because they are careless, but because the patient is
  mid-sentence and the doctor is looking at them, not the screen;
- the session can end abruptly. A phone rings, a laptop lid closes, a browser crashes, the wifi
  drops in a building with thick walls;
- **losing three minutes of typed examination notes is worse than losing the whole visit.** A lost
  visit is obvious and gets redone. Silently losing the last paragraph is not noticed until the
  record is read months later, by which time nobody can reconstruct it.

Q2 through Q5 are all consequences of that paragraph.

---

## 2. Out of scope

Payments · reports · the public booking page · WhatsApp · the AI tool layer · the patient detail
**screen** (see §3) · lab integrations · drug-interaction checking.

**One boundary call that is judgement rather than omission: no drug database.** Prescription items
are free text plus structured dose fields (Q7). A drug dictionary with interaction checking is a
medical-safety feature that is wrong to half-build — a list that is incomplete, or interaction
warnings that are absent for the pair that mattered, is worse than a plain text field, because the
doctor stops looking. If it is ever built it needs a real source and a real ruling.

---

## 3. What is already true

Larger than usual, and it changes the shape of this phase: **the schema for all of it already
exists** from Phase 1, and it is already protected.

| | |
|---|---|
| **Tables** | `visits`, `visit_revisions`, `prescriptions`, `prescription_items`, `attachments`, `treatment_plans`, `treatment_plan_sessions` — all present |
| **RLS** | `ENABLE` **and** `FORCE` on every one of them. Verified 2026-09-02 |
| **Audit** | Every one carries its `_audit` trigger. Verified 2026-09-02, including `attachments`, whose historical gap `19-patient-transfers.sql` warns about |
| **Append-only** | `visit_revisions` has the D5 `BEFORE UPDATE OR DELETE` trigger. A correction is a new row, never an edit |
| **The read side** | `clinical-summary` and `clinical-history` already exist and are already `visits.readContent` — `NONE` for OWNER, ADMIN and RECEPTIONIST, `FULL` only for DOCTOR |
| **The access rule** | `clinical.access.ts` already implements `own patient && PRESENT`, and the transfer grant already relaxes presence (D24) |
| **The leak sweep** | `clinical-leak-guard.integration.spec.ts` (Q26) sweeps ten reception-facing endpoints for clinical sentinels. **Every endpoint this phase adds must be added to its list** |
| **Reception's view** | `listVisitHistory` already returns metadata only, by explicit SQL column list |

**So this phase adds almost no schema.** What it adds is the first *write* path into clinical
tables, which is a much sharper thing than it sounds — see Q1.

**The patient detail screen was scoped in Phase 3 (Q18) and never built.** Its backend exists
(profile, visit metadata, insurance, `PATCH /patients/:id`); the screen does not. It is listed in §9
as inherited, unbuilt work rather than quietly folded in here.

---

## 4. Questions and rulings

Thirteen, none ruled. My reasoning and a recommendation on each, so they can be answered in one
pass. Where I would pick something, I say so and say why; where the call is genuinely the founder's,
I say that instead of guessing.

### Q1. How is §8's boundary proven — per endpoint, or per phase? — **Founder's instruction: per endpoint. My proposal below.**

His framing, and it is the right one: *"Phase 4 is where clinical content is actually created, so
§8's boundary moves from theoretical to load-bearing. Every endpoint you add is one reception must
not reach."*

Phase 3 ended with a sweep (Q26) that walks ten reception-facing endpoints and asserts five clinical
sentinel strings appear in none of them. That is a per-*phase* guard: it is a list, and a list is
only as good as whoever remembers to append to it. Q25's entire finding is that remembering does not
work.

**Recommended: make the list a build failure rather than a convention.** A spec that scans the
controllers for every route and requires each to appear in exactly one of two registries —
*doctor-only clinical* or *reception-facing and swept* — and fails when a route appears in neither.
That is `own-capability-enforcement.ts`'s proven shape (Q24), which has already been broken
deliberately and watched to fail, applied to a second invariant.

Then the per-endpoint proof is mechanical rather than remembered:

1. a new route cannot merge without being classified — the build says so;
2. classifying it *reception-facing* adds it to the sweep automatically, so it is asserted against
   real clinical content on the next run;
3. classifying it *doctor-only* requires a paired test that a `RECEPTIONIST` token gets **403 at the
   guard**, not a filtered response.

**The thing to avoid**, and it is the trap Q26 documented: an audit of Prisma `include`s is the
wrong audit. A nested clinical include is not itself a leak — `describeQueue` fetched three clinical
columns during a deliberate break and leaked nothing, because it maps rows field by field. The leak
appeared only when the row was *also spread into the response*. So the question is never what a
query selects; it is what reaches the wire, and only a behavioural sweep answers that.

### Q2. What is a draft, and where does it live? — **OPEN. Recommendation: the visit row itself, in a `DRAFT` status.**

The three candidates, and why I would pick the third:

**`localStorage` on the doctor's device.** Rejected. It survives a crash but not a closed laptop
opened in another room, it is invisible to every other part of the system, and it puts clinical
content in browser storage on a shared machine — which is a PDPL question nobody has asked. It also
cannot be recovered by anyone but that browser, so "my notes are gone" has no remedy.

**A separate `visit_drafts` table.** Rejected, but less obviously. It keeps drafts away from the
real record, which sounds clean, and it means a draft cannot be mistaken for a finished visit. But
it duplicates every clinical column, and the moment the two disagree — a schema change applied to
one and not the other — the bug is silent and clinical. It also makes "promote draft to visit" a
copy, and a copy is a place data goes missing.

**The `visits` row itself, written from the first keystroke, with `status = 'DRAFT'`.** Recommended,
and more strongly than I expected before checking: **`VisitStatus` is `DRAFT | COMPLETED` and has
been since Phase 1.** The schema already anticipated exactly this, and nothing has ever written a
`DRAFT` row. A draft visit is genuinely what this is — the visit is happening, it is simply not
finished. One set of columns, one row, no promotion step, and the existing audit trigger records
every change from the first keystroke.

That the enum already carries `DRAFT` is not proof the design is right, but it does mean choosing
either other option leaves a value in the schema that nothing produces — which is the
`appointments.queueActions` shape Q24 found: a label in the model that reads as a live rule and
is enforced by nothing.

The cost is that a `DRAFT` visit is a real row, so **everything that reads visits must exclude
drafts or deliberately include them** — `listVisitHistory`, the clinical summary's `recentVisits`,
the patient detail screen. That is a real risk and it is the same shape as every other one this
project has found: a filter someone forgets. It should be handled the way tenant scoping is —
one function that every reader calls — rather than a `WHERE status <> 'DRAFT'` copied into six
queries.

**This is the founder's call**, because it is expensive to reverse once real clinical data exists.

### Q3. What triggers a save, and what does the doctor see? — **OPEN. Recommendation: debounced autosave, with an honest indicator.**

Recommended: save two seconds after typing stops, and on blur of any field. No save button at all
as the primary path — a button is a thing the doctor will not press, per §1.

**What they see matters more than the interval.** Three states, and the third is the one that gets
skipped:

- *saved* — quiet, unobtrusive, a timestamp;
- *saving* — brief;
- **failed** — loud, persistent, and it must not disappear on its own. A toast is wrong here for the
  same reason it was wrong for transfer rejections in Phase 3: the doctor is looking at the patient,
  not the screen, and a notice nobody was looking at is the same as no notice.

**A failed autosave must also stop pretending.** If the network is down, the indicator says so and
keeps saying so, and the text stays in the field. The failure this prevents is the doctor seeing a
stale "saved 10:42" while three minutes of typing exists only in the DOM.

Open sub-question I cannot answer alone: **should a failed save block navigation away from the
screen?** A `beforeunload` prompt is intrusive and browsers increasingly ignore it. My inclination is
no blocking, but a visit with unsaved changes should be recoverable — which is Q4.

### Q4. What exactly survives a browser crash mid-sentence? — **OPEN. Recommendation: everything up to the last debounce, and say so honestly.**

With Q2's recommendation and Q3's autosave, the honest guarantee is: **everything typed more than
about two seconds before the crash.** Not "nothing is lost" — that would be a promise the design
cannot keep, and an overstated guarantee is worse than a modest one, because it stops people
saving.

What that requires, concretely:

- the draft is on the server, so a different device recovers it;
- reopening the visit screen for that appointment loads the draft rather than a blank form, and
  **says** it is resuming a draft with a timestamp, rather than silently filling the fields — a
  screen that quietly restores stale text is how a previous patient's notes end up in this one's
  record;
- the last-saved instant is stored and shown.

**The claim needs a test that behaves like a crash, not like a logout**: write, kill the client
without any cleanup, reopen, assert the text is there. This is exactly the "prove the guarantee"
discipline — a resumable draft that has never been observed resuming is not one.

### Q5. When does a visit stop being editable, and what is an amendment? — **OPEN. This one is a genuine ruling and I would not guess.**

`visit_revisions` already exists, is append-only, and **requires a `reason`** — the column is
`NOT NULL`. That is a design decision already made by someone: amending a finished visit must be
explained.

So there is a line somewhere: before it, editing is just *typing*; after it, editing is *amending*
and costs a reason. The candidates:

- **On `COMPLETE`** — the queue action that ends the consultation. Clean, already exists, and the
  doctor's own act. But it means finishing the queue row locks the notes, and a doctor who completes
  then remembers something must file an amendment for a sentence they meant to type.
- **A separate "sign" action on the visit screen** — the visit is finished when the doctor says it
  is, independent of the queue. More faithful to how clinicians work, and it makes `DRAFT → FINAL`
  explicit. Costs a second action and the risk of visits that are never signed.
- **Time-based** — locks after N hours. Rejected; a clock is not a clinical judgement.

I lean to the second, and note that the first is nearly free given `COMPLETE` already exists. **The
question the founder should answer is not which is tidier but: is a doctor who forgets a sentence
required to file an amendment with a reason, or not?** Everything else follows.

### Q6. Can two people edit one visit at once? — **OPEN. Recommendation: last-write-wins is wrong here; use the same compare-and-set the queue uses.**

The realistic case is not two doctors — it is **one doctor on two devices**, or one doctor who left
the visit open on the clinic desktop and reopened it on a phone. Silent last-write-wins there
deletes clinical text with no trace.

Recommended: every autosave carries the revision it was based on, and a mismatch is refused with a
message naming what happened, exactly like Q2's queue move in Phase 3. The doctor then sees a real
choice rather than a silent overwrite.

**Not recommended: locking.** A lock left behind by a closed laptop is a visit nobody can write to,
in front of a patient.

### Q7. What is a prescription item? — **OPEN. Recommendation: free-text drug name plus structured dose fields.**

No drug database (§2). But *entirely* free text makes a prescription unprintable in any consistent
layout and unsearchable later.

**Checked, and this question is already answered by the schema.** `prescription_items` carries
`medication_name`, `dose`, `frequency`, `duration`, `instructions` and `sort_order` — free-text drug
name plus structured dose fields, which is exactly the shape I would have proposed. So there is
**no schema change here**, and the recommendation is simply to use it as written rather than to
extend it.

`sort_order` is worth noting because it implies a decision someone already made: prescription lines
have a deliberate order and the doctor can rearrange them. That is a UI requirement hiding in a
column.

**Open and genuinely the founder's:** does the doctor want a **recently-prescribed list** to pick
from — his own last twenty drugs — as a typing shortcut? It is the single highest-value affordance
for someone typing with a patient opposite, and it needs no drug database at all. I would build it;
it is his call whether it is Phase 4 or later.

### Q8. How does a prescription reach the patient? — **OPEN. Recommendation: print first, token link second.**

`prescriptions.printed_count` and `prescription_access_tokens` both already exist, which tells us
someone already intended both.

Recommended: **printing is the Phase 4 path** — Egyptian pharmacies expect paper, and a print
stylesheet is far less work than a patient-facing web page with its own auth story. The token link
exists in the schema and can stay unbuilt without anything looking broken.

**Flagged rather than absorbed:** a patient-facing prescription page is a page with **no login**
that displays clinical content. That is a new security surface, not a small feature, and it deserves
its own ruling rather than arriving as part of "prescriptions". If it is wanted in Phase 4, it
should be its own checkpoint with its own Definition of Done.

### Q9. Where do attachment files actually go? — **OPEN. Blocking for the attachments checkpoint.**

`attachments.storage_key` exists; nothing reads or writes it. `ARCHITECTURE.md` §5 says
"S3-compatible (MinIO self-hosted option)" behind a `StorageProvider` interface, and **no
environment variable for it exists** — `.env.example` has no bucket, endpoint or credential.

So this checkpoint introduces a new required environment variable and probably a new container,
which means `docs/SETUP.md` and `docs/DEPLOY.md` both change (CLAUDE.md requires SETUP.md be
checked whenever a change adds a service or a required variable).

Three options, and the middle one is mine:

- **Local filesystem volume.** Simplest, works today, and wrong the moment there is more than one
  API container — the file is on the wrong machine and the failure is a broken image, not an error.
- **MinIO in `docker-compose`, S3 API.** Recommended. Same interface as production S3, in-country by
  construction, one more container. Development and production differ by configuration rather than
  by code path, which is the property that matters.
- **A managed S3 from the start.** Fewest moving parts in production, but it puts patient scans in a
  third-party bucket, and whether that is lawful under Egyptian data rules is an open legal question
  nobody in this project can answer. It should be recorded as one rather than assumed either way.

**Never serve attachments from a public URL.** They must be fetched through the API under the same
`visits.readContent` gate as the notes they belong to, or the doctor-only rule has a hole with a
URL in it.

### Q10. Can a doctor photograph a document with the phone camera? — **OPEN. Recommendation: yes, and it is nearly free.**

`<input type="file" accept="image/*" capture="environment">` opens the camera directly on iOS and
Android and needs no native code, no permissions dialogue of our own, and no PWA. Given the doctor
is iPhone-first, this is likely the *most-used* attachment path rather than a nice-to-have.

Two consequences to rule on: a phone photo is 3–8 MB, so there needs to be a size cap and probably
client-side downscaling; and **this is the first feature that cannot be tested at all without a real
iPhone**, which is Q11.

### Q11. What would it take to test one screen on a real iPhone over the LAN? — **Answered below. This is the founder's question and the answer is "more than `--host`, and the extra part is one line."**

Checked rather than assumed, on 2026-09-02.

**What already works.** The dev server proxies `/api` server-side, so the phone only ever talks to
Vite on 5173 — the API stays on `localhost:3000` and needs no exposure. And the app uses **no
secure-context-only browser API**: no `crypto.subtle`, no service worker, no `navigator.clipboard`,
no geolocation, and there is no PWA manifest to fail. Those are the usual reasons "it works on
desktop, not on the phone", and none of them applies here.

**The three steps.**

1. `npm run dev -- --host` — `vite.config.ts` sets `server: { port: 5173 }` with no `host`, so it
   binds loopback only. `--host` binds all interfaces and prints the LAN URL.
2. **A Windows Firewall inbound rule for port 5173** on the private profile. Without it the phone
   times out with no error anywhere, which reads exactly like a wrong IP address.
3. The phone and the machine on the same network, with client isolation off — most home routers are
   fine, most guest networks are not.

**And then the part that is not obvious, and would have cost an afternoon.** The refresh cookie is
set `httpOnly; Secure; SameSite=Strict` in `auth.controller.ts:65`, and **`secure: true` is
hardcoded, not conditional on environment**. Safari will not store a `Secure` cookie delivered over
plain `http://192.168.x.x`. So over the LAN:

- login **appears to succeed** — the access token comes back in the response body and lives in
  memory;
- the app works for **fifteen minutes**, the access token's TTL;
- the first page reload calls `/api/auth/refresh` with no cookie, gets a 401, and logs the reviewer
  out.

That failure would present as *"Safari doesn't keep me logged in"* — a browser bug — when it is a
cookie flag. Worth knowing before the first attempt rather than during it.

**So: is it enough for what Phase 4 needs?** Partly, and the split is worth stating.

- **Layout, RTL and typography: yes, immediately.** The login screen and the component gallery need
  no session at all, and they exercise the 34 CSS logical-property utilities and the Arabic
  rendering that have never met WebKit. That is the highest-value first look and it costs three
  steps.
- **Anything behind a login: not without one more decision.** Two ways, and I would not pick between
  them without a ruling because one of them touches auth:
  - **HTTPS in dev via a locally-trusted certificate** (`mkcert`, `server.https` in Vite). Leaves
    `secure: true` untouched, which is the safer property. Costs installing a CA on the iPhone once.
  - **Make `secure` conditional on an environment variable.** One line, and it is a change to how
    auth cookies are issued — `CLAUDE.md` requires asking before touching auth, so this is his call,
    not mine. The risk is not theoretical: a flag that can be turned off is a flag that can be off in
    production, so it would need to fail closed and be asserted by a test.

**Recommendation: do the three steps and look at the login screen and gallery this week, before
Phase 4's first screen is written.** It is the cheapest possible version of the check, it needs no
ruling from anyone, and it would tell us whether the RTL layout survives WebKit at all — which is
the question that has been open across three phases and which every Phase 4 screen compounds.

### Q12. Does reception see that a visit is in progress? — **OPEN. Recommendation: yes, metadata only, and it costs nothing.**

The queue already shows `IN_CONSULTATION`. The useful addition is whether notes have been *started*
— which is a fact about workflow, not clinical content. It also gives reception a reason not to
interrupt.

Trivial to get wrong in the direction that matters: it must be a boolean or a timestamp, never a
preview of the text.

### Q13. What happens to a draft when the appointment is cancelled or no-showed? — **OPEN. Recommendation: it survives, visibly.**

A `DRAFT` visit whose appointment becomes `CANCELLED` or `NO_SHOW` is exactly the transfers `LAPSED`
problem in another costume: something is left open that no workflow will close.

Recommended: the draft is **kept** — clinical content is never hard-deleted (CLAUDE.md) — and
surfaced to its doctor as an unfinished visit. Silently discarding typed clinical text because a
queue status changed would be the worst possible resolution.

---

## 5. Schema changes

**Small, because Phase 1 built all of it.** Everything below is subject to the §4 rulings.

| Change | Depends on |
|---|---|
| ~~A `DRAFT` value in `VisitStatus`~~ — **already present**, `DRAFT \| COMPLETED`, since Phase 1 | Q2 |
| ~~Structured dose fields on `prescription_items`~~ — **already present**: `medication_name`, `dose`, `frequency`, `duration`, `instructions`, `sort_order` | Q7 |
| A revision/version column on `visits` for compare-and-set | Q6 |
| `visits.last_saved_at`, or reuse `updated_at` — probably reuse, and a new column needs an argument | Q3, Q4 |
| **No new table is expected.** If one appears, that is a signal a ruling went the other way | — |

**So the likely total schema change for this phase is one integer column.** That is worth stating
plainly, because it is the opposite of what a phase called "the visit screen, prescriptions and
attachments" sounds like, and it should change how the effort is estimated: this phase is almost
entirely write paths, guards and screens over a schema that already exists.

**`prisma/sql/` numbering: the next free number is 22.** Nothing has claimed it. Checked against
every branch, not just `develop`.

---

## 6. Definition of Done

Written to be checkable. Boxes get ticked against evidence, never against recollection — and an
unticked box costs nothing.

**Clinical boundary**

- [ ] **Every route in the product is classified** — doctor-only or reception-facing — and a route
      in neither fails the build. Proven by adding an unclassified route and watching it fail
- [ ] **Every endpoint this phase adds is in the sweep or paired with a 403 test.** Per endpoint,
      not per phase (Q1)
- [ ] `clinical-leak-guard` still passes with the new endpoints in it, against real clinical content
- [ ] A `RECEPTIONIST` token gets **403 at the guard** on every clinical write route — refused before
      any handler runs, not a filtered response

**The typing guarantee**

- [ ] **A visit survives a simulated crash**: text typed, client killed without cleanup, screen
      reopened, text present. Not a logout — a kill
- [ ] A failed autosave is **visible and persistent**, and the indicator does not claim "saved"
- [ ] Reopening a visit with a draft **says** it is resuming one, with a timestamp
- [ ] Two clients editing one visit: the second is refused with a message, not silently overwritten
      (Q6)

**Clinical record integrity**

- [ ] An amendment after the visit is final writes a `visit_revisions` row **with a reason**, and the
      original values are recoverable from it
- [ ] `visit_revisions` cannot be updated or deleted — the D5 trigger proven by attempting both
- [ ] A draft is excluded from every reader that should not show it, **through one shared function**,
      and adding a seventh reader does not mean a seventh chance to forget

**Attachments**

- [ ] An attachment is fetched **through the API** under `visits.readContent`, never from a public
      URL. Proven by attempting the direct storage URL and being refused
- [ ] A reception token cannot fetch an attachment's content
- [ ] Upload from an iPhone camera works on a real device
- [ ] `docs/SETUP.md` and `docs/DEPLOY.md` updated for the new service and variable, and SETUP.md
      re-run far enough to prove the new step

**WebKit** — see §9. Not a Phase 4 deliverable by default; listed because every screen here
compounds it.

- [ ] At least one screen rendered on a real iPhone, with the result recorded

---

## 7. Checkpoints

Backend first, screen last — the founder's review time is the scarce resource and backend
correctness is proven by tests.

1. **Rulings** — §4 answered. Nothing is built before this.
2. **The route classification guard** (Q1). First, deliberately: it is the thing that makes every
   later checkpoint's boundary self-proving, and building it last would mean auditing by hand in
   between. → **checkpoint**
3. **Visit write path + draft/autosave service + tests**, including the crash test. → **checkpoint**
4. **Prescriptions service and endpoints + tests.** → **checkpoint**
5. **Attachments: storage provider, upload, gated download + tests.** → **checkpoint**
6. **The visit screen.** The founder's eyes. → **checkpoint**
7. **Prescription printing and the attachment UI.** → **checkpoint**

---

## 8. Endpoints

Sketch, not a contract — the §4 rulings move these.

| | | |
|---|---|---|
| `POST` | `/visits` | Start a draft for an appointment. `visits.write` |
| `PATCH` | `/visits/:id` | Autosave. Carries the expected revision (Q6) |
| `POST` | `/visits/:id/finalise` | Q5's line, if Q5 rules for an explicit action |
| `POST` | `/visits/:id/amend` | Writes a `visit_revisions` row. Requires a reason |
| `GET` | `/visits/:id` | Doctor-only. Full clinical content |
| `POST` | `/visits/:id/prescriptions` | |
| `POST` | `/patients/:id/attachments` | Multipart. Size-capped |
| `GET` | `/attachments/:id/content` | Gated download. **Never a redirect to storage** |

Every one of these is `visits.readContent` / `visits.write` — `NONE` for reception — and every one
must be classified under Q1 before it merges.

---

## 9. What remains genuinely uncertain

- **WebKit, now across four phases.** `PHASE-1.md:381`: *"no part of this application has been
  rendered by WebKit."* `PHASE-2.md` repeats it twice. Verified again 2026-09-02: no Playwright, no
  Puppeteer, no `browserslist`, no browser job in CI. Concretely exposed: **34 CSS logical-property
  utilities** (this class has already bitten once — `4b7e14a`, *"`inset-inline-*` is not a Tailwind
  utility — it generated no CSS"*, found by looking rather than by a test) and **15 `type="date"` /
  `type="time"` inputs**, which on iOS are wheel pickers rather than text fields and are the most
  likely place an Arabic RTL form breaks visibly. Q11 says what the cheapest first look costs.

- **Phase 3's unbuilt items, inherited explicitly rather than folded in.** The patient detail
  **screen** (Q18) — its backend exists, the screen does not; **outstanding balance** and
  **appointment history** endpoints; and the **seed produces an empty queue**, recorded as actively
  false on 2026-08-31 — `generate.ts` emits no `ARRIVED`/`WAITING`/`IN_CONSULTATION`, so a freshly
  seeded board is blank. That last one blocks visual review of anything queue-shaped, including this
  phase's entry point.

- **Whether patient scans may lawfully sit in a third-party bucket** (Q9). Neither of us knows
  Egyptian data-residency rules. Recorded as an open legal question, and the design should make
  either answer a configuration change rather than a rewrite.

- **A patient-facing prescription page has no login and shows clinical content** (Q8). If it is
  wanted, it is its own security ruling.

- **`appointments.write` is still one capability doing two jobs** (Q25, §9 of Phase 3). Unchanged,
  and the matrix change is still the founder's call.

- **The doctor's validated intent is a sample of one.** §1 rests on it. Worth re-asking after the
  first week of real use, because the whole screen is shaped by it.
