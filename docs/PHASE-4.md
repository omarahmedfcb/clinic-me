# Phase 4 — the visit screen, prescriptions, and attachments

**Nothing here is built.** Scope and rulings, for review before the first line.

Sixteen questions. **Six ruled by the founder on 2026-09-02** and marked with his words. **Nine
ruled by me** where the reasoning was clear, each saying plainly what I chose so it is cheap to
overturn. **One is a question back to him** (Q16, the iPhone), and **two carry a flagged
uncertainty** inside an otherwise settled ruling — Q6 and Q11.

---

## 1. What this phase is

The first phase in which **clinical content is created**. Everything before it moved patients around
a board; this one writes what happened to them.

| | |
|---|---|
| **The visit screen** | Complaint, history, examination, diagnosis, plan, notes, follow-up. Reached from the queue when a patient is `IN_CONSULTATION` |
| **Prescriptions** | Written by the doctor during the visit, and printed |
| **Attachments** | Lab results, scans, photographs, against a patient and optionally a visit |

**Payments stay out**, by ruling. Phase 3 already reads `remaining_minor` for display; recording,
adjusting, discounting and refunding are not here.

### The assumption the whole phase rests on

**The doctor has validated that he will type notes during the consultation and write prescriptions
himself.** That is load-bearing rather than a preference: if it is wrong, the screen is wrong rather
than awkward, and the product a doctor who dictates afterwards needs is a transcription queue, not a
consultation screen.

So the screen is designed for **someone typing while a patient sits opposite them**, which is a
constraint and not a mood. Concretely:

- attention is divided and the typing is interrupted constantly;
- the doctor will not click "save" — not from carelessness, but because the patient is mid-sentence
  and the doctor is looking at them;
- the session can end abruptly: a phone rings, a lid closes, wifi drops in a building with thick
  walls;
- **losing three minutes of typed examination notes is worse than losing the whole visit.** A lost
  visit is obvious and gets redone. Silently losing the last paragraph is not noticed until the
  record is read months later, when nobody can reconstruct it.

Q1 through Q7 are all consequences of that paragraph.

---

## 2. Out of scope

Payments · reports · the public booking page · WhatsApp · the AI tool layer · lab integrations ·
drug-interaction checking · note templates (Q3) · e-prescribing (Q9).

---

## 3. What is already true

Bigger than usual, and it changes the shape of the phase: **the schema exists and is already
protected.**

| | |
|---|---|
| **Tables** | `visits`, `visit_revisions`, `prescriptions`, `prescription_items`, `attachments`, `treatment_plans`, `treatment_plan_sessions` — all present |
| **RLS** | `ENABLE` **and** `FORCE` on every one. Verified 2026-09-02 |
| **Audit** | Every one carries its `_audit` trigger, including `attachments`, whose historical gap `19-patient-transfers.sql` warns about. Verified 2026-09-02 |
| **Append-only** | `visit_revisions` has the D5 `BEFORE UPDATE OR DELETE` trigger. A correction is a new row |
| **`VisitStatus`** | Already `DRAFT \| COMPLETED`, since Phase 1. **Nothing has ever written a `DRAFT` row** |
| **`prescription_items`** | Already `medication_name`, `dose`, `frequency`, `duration`, `instructions`, `sort_order` |
| **The read side** | `clinical-summary` and `clinical-history` exist and are `visits.readContent` — `NONE` for OWNER, ADMIN and RECEPTIONIST |
| **The access rule** | `clinical.access.ts` implements `own patient && PRESENT`; the transfer grant relaxes presence (D24) |
| **The leak sweep** | `clinical-leak-guard.integration.spec.ts` (Phase 3 Q26) sweeps ten reception-facing endpoints. Every endpoint added here must join it — see Q13 |

**The likely total schema change for this phase is one integer column.** That is the opposite of
what the phase title suggests and should change how it is estimated: this is almost entirely write
paths, guards and screens over a schema that already exists.

---

## 4. Questions and rulings

### Q1. How many screens is the visit? — **RULED by the founder: one.**

His words: *"ONE screen. A doctor who has to remember which tab holds the allergy while typing a
diagnosis is being asked to do the system's job. Progressive disclosure, everything reachable
without navigation."*

The reasoning generalises past this screen, so it is worth stating rather than just obeying: tabs
move working memory from the machine into the person, and this person is already holding a
consultation. Anything that is *context* — allergies, current medication, the last visit's diagnosis
— must be visible or one disclosure away, never behind a navigation that loses the typing.

Two consequences that follow and are not optional:

- **progressive disclosure must not unmount.** A collapsed section that discards its contents is a
  tab wearing different clothes. Collapsed means hidden, not destroyed;
- **the safety context is already available.** `clinical-summary` returns allergies, current
  medication, active treatment plans and recent visits in one call. This screen consumes it rather
  than assembling its own.

### Q2. Where does the draft live, and who can see it? — **RULED by the founder: autosaved, and private to its author.**

His words: *"Yes to autosave, but the draft is the doctor's private working copy until completed.
Reception must not see a half-written diagnosis on the queue, and neither should another doctor.
Draft is visible to its author only."*

**Where it lives — mine, and the schema already agrees.** The `visits` row itself, written from the
first keystroke, `status = 'DRAFT'`. `VisitStatus` has been `DRAFT | COMPLETED` since Phase 1 and
nothing has ever written a `DRAFT` row. The two alternatives I considered and rejected:

- **`localStorage`.** Survives a crash but not a closed laptop opened in another room, is invisible
  to the rest of the system, and puts clinical text in browser storage on a shared machine — a PDPL
  question nobody has asked. "My notes are gone" would have no remedy.
- **A separate `visit_drafts` table.** Duplicates every clinical column, and the day the two shapes
  disagree the bug is silent and clinical. Promotion to a real visit is a copy, and a copy is a
  place data goes missing.

Choosing either would also leave `DRAFT` in the schema with nothing producing it — the
`appointments.queueActions` shape Q24 found, a value that reads as a live rule and is enforced by
nothing.

**Author-only visibility is the load-bearing half, and it is a filter — which is this project's
most-repeated failure.** Every reader of `visits` must exclude other people's drafts:
`listVisitHistory`, `clinical-summary`'s `recentVisits`, the patient detail screen, the clinical
history endpoint, and anything Phase 5 adds. Six chances to forget, and forgetting shows a
half-written diagnosis to someone who must not see it.

So it is **not** a `WHERE status <> 'DRAFT'` copied into six queries. It is one function that every
reader calls, the way `doctor-scope.ts` owns the ownership rule — and per Q13's guard, a reader that
does not call it should fail the build rather than be caught in review.

### Q3. Are notes free text, or a template? — **RULED by the founder: free text. No templates in Phase 4.**

His words: *"Notes are free text. No templates in Phase 4. The doctor said he types; he did not say
he wants a form. Templates are a Phase 6+ conversation once we have seen what he actually types."*

Worth recording why this is the stronger position rather than the smaller one: a template built
before anyone has read a month of real notes encodes a guess about the specialty, and the failure
mode is not an unused feature — it is a doctor filling in fields to make the form happy and writing
the real note somewhere else. The data then looks structured and is worthless.

### Q4. What triggers a save, and what does the doctor see? — **RULED by me.**

**Two seconds after typing stops, and on blur of any field.** No save button as the primary path — a
button is a thing this doctor will not press, per §1. A manual "save now" may exist as a
reassurance affordance; it must never be the thing that makes saving happen.

**What they see matters more than the interval.** Three states, and the third is the one that gets
skipped:

- *saved* — quiet, with a timestamp;
- *saving* — brief;
- **failed** — loud, persistent, and it must not fade. A toast is wrong here for exactly the reason
  it was wrong for transfer rejections in Phase 3: the doctor is looking at the patient, and a
  notice nobody was looking at is the same as no notice.

**A failed save must stop claiming success.** If the network is down, the indicator says so and
keeps saying so, and the text stays in the field. The failure this prevents is a doctor seeing a
stale "saved 10:42" while three minutes of typing exists only in the DOM.

**Not blocking navigation.** I considered a `beforeunload` prompt and rejected it: browsers
increasingly ignore it, it fires on every ordinary navigation, and the recoverability in Q5 is a
better answer than a dialogue nobody reads.

### Q5. What survives a browser crash mid-sentence? — **RULED by me: everything older than about two seconds, and the guarantee is stated modestly on purpose.**

With Q2's server-side draft and Q4's autosave, the honest guarantee is **everything typed more than
roughly two seconds before the crash** — not "nothing is lost". An overstated guarantee is worse
than a modest one, because it is the reason people stop saving.

What it requires:

- the draft is on the server, so another device recovers it;
- reopening the visit **says** it is resuming a draft, with a timestamp, rather than silently
  filling the fields. A screen that quietly restores text is how a previous patient's notes end up
  in this one's record;
- the last-saved instant is stored and shown.

**Proven by a test that behaves like a crash, not like a logout**: type, kill the client with no
cleanup, reopen, assert the text. A resumable draft nobody has watched resume is not one.

### Q6. When is a visit finished, and what is an amendment? — **RULED by the founder for the amendment. The completion trigger is mine, and it is the one thing here I would most like sanity-checked.**

His words: *"A completed visit is editable only through the correction path we already designed: a
reason, a `visit_revisions` row, and the original preserved. Never a silent edit."*

That settles what happens *after*. `visit_revisions.reason` is already `NOT NULL`, so the schema has
carried this decision since Phase 1.

**What completes a visit — mine: the queue's existing `COMPLETE` action, not a second "sign"
button.** Reasoning: two separate acts can diverge, and a `COMPLETED` queue row sitting next to a
`DRAFT` visit is precisely the open-thing-no-workflow-closes shape that produced `LAPSED` transfers
in Phase 3. One act cannot disagree with itself.

**The consequence, stated plainly because it is the part worth checking with a real doctor:** a
doctor who completes the consultation and then remembers a sentence must file an amendment, with a
reason, to add it. That may be exactly right — it is what a clinical record is for — or it may be a
friction that produces sparse notes and a habit of not completing. **I cannot resolve that from
here; it is a question about how he actually works.** If it turns out wrong, the fix is a short
grace window after `COMPLETE` during which edits are still edits, which is a small change and does
not alter the schema.

### Q7. Can the same visit be edited from two places at once? — **RULED by me: compare-and-set, never last-write-wins, never a lock.**

With Q2's author-private drafts the realistic case is not two doctors — it is **one doctor on two
devices**, or one who left the visit open on the clinic desktop and reopened it on a phone. Silent
last-write-wins there deletes clinical text with no trace.

Every autosave carries the revision it was based on; a mismatch is refused with a message naming
what happened — the same compare-and-set the queue already uses (Phase 3 Q2). This is the one
integer column §5 mentions.

**Not a lock.** A lock left behind by a closed laptop is a visit nobody can write to, in front of a
patient.

### Q8. What is a prescription item? — **RULED by the founder: free text with autocomplete from this clinic's own history.**

His words: *"Medication is free text with autocomplete from what this clinic has prescribed before —
that gives the benefit without the regulatory surface."*

**No schema change.** `prescription_items` already carries `medication_name`, `dose`, `frequency`,
`duration`, `instructions` and `sort_order`. The autocomplete is a query over this tenant's existing
`medication_name` values — no dictionary, no external source, nothing to license, and no claim that
the list is complete or safe.

`sort_order` is worth noting as a requirement hiding in a column: prescription lines have a
deliberate order and the doctor can rearrange them.

### Q9. How does a prescription reach the patient? — **RULED by the founder: it prints.**

His words: *"Prescriptions print. No e-prescription, no signature, no drug database."*

So Phase 4 builds a print stylesheet and increments `printed_count`. **`prescription_access_tokens`
stays in the schema and stays unbuilt** — a patient-facing page with no login that displays clinical
content is a new security surface and would need its own ruling and its own Definition of Done. It
is not arriving as a side effect of "prescriptions".

### Q10. What may be attached, how big, and can it be deleted? — **RULED by the founder.**

His words: *"images and PDFs, up to 10MB, virus-scanned if that's cheap and flagged as a gap if it
isn't. Store outside the database. Deletion is archival, never destructive — same as everything else
clinical."*

- **Types:** images and PDFs only, enforced by sniffing the content, not by trusting the declared
  MIME type or the file extension — both are caller-supplied.
- **Size:** 10 MB, enforced server-side. The client also downscales photographs (Q12).
- **Deletion:** `attachments.archived_at` already exists. Archive sets it; nothing deletes rows and
  nothing deletes the stored object.

**On virus scanning: it is not cheap, so it is flagged as a gap rather than half-built.** ClamAV is
the realistic option and it means another container holding a signature database of roughly a
gigabyte in memory, plus a signature-update cadence that is itself an operational commitment, on a
server `DEPLOY.md` sizes at 2 vCPU / 4 GB. A scanner with stale signatures that nobody notices has
stopped updating is worse than none, because it is believed.

What is done instead, and it is cheap:

- content sniffing, so a `.pdf` that is really an executable is refused at upload;
- **downloads are always served `Content-Disposition: attachment`, never inline**, so nothing is
  rendered or executed in the browser context;
- the storage bucket is private and never a public URL (Q11).

**Recorded as an open gap**, in the founder's own framing, for a later ruling.

### Q11. Where do the files actually live? — **RULED: outside the database (his), and MinIO behind an S3 interface (mine). One flagged uncertainty.**

`attachments.storage_key` exists; nothing reads or writes it. `ARCHITECTURE.md` §5 says
"S3-compatible (MinIO self-hosted option)" behind a `StorageProvider` interface, and **no
environment variable for it exists anywhere** — `.env.example` has no bucket, endpoint or
credential.

**Mine: MinIO in `docker-compose`, spoken to over the S3 API**, so development and production differ
by configuration rather than by code path. The alternatives:

- **A local filesystem volume** — simplest, and wrong the moment there is a second API container:
  the file is on the other machine and the symptom is a broken image rather than an error.
- **A managed S3 from the start** — fewest moving parts, but see below.

**The flagged uncertainty, which is genuinely not mine to settle:** whether patient scans may
lawfully sit in a third-party bucket outside Egypt is an open legal question neither of us can
answer. The design keeps it a configuration change either way — one `StorageProvider`, one endpoint
variable — so answering it later costs a config edit rather than a rewrite.

**This checkpoint adds a service and a required environment variable, so `docs/SETUP.md` and
`docs/DEPLOY.md` both change**, per CLAUDE.md.

### Q12. Can the doctor photograph a document with the phone? — **RULED by me: yes.**

`<input type="file" accept="image/*" capture="environment">` opens the camera directly on iOS and
Android with no native code, no permission dialogue of our own, and no PWA. Given the doctor is
iPhone-first this is likely the *most-used* attachment path rather than a nice-to-have.

A phone photo is 3–8 MB against a 10 MB cap, so the client **downscales before upload** — long edge
2000px, re-encoded — which keeps a document legible and takes a typical capture under 1 MB.

**This is the first feature that cannot be tested at all without a real iPhone**, which is Q16.

### Q13. How is §8's boundary proven — per endpoint or per phase? — **RULED by me: per endpoint, and by a guard that fails the build.**

The founder's framing: *"Phase 4 is where clinical content is actually created, so §8's boundary
moves from theoretical to load-bearing. Every endpoint you add is one reception must not reach."*

Phase 3 ended with a sweep (Q26) over ten reception-facing endpoints. That is a per-*phase* guard: a
list, and a list is only as good as whoever remembers to append to it. Q25's entire finding is that
remembering does not work.

**So the list becomes a build failure.** A spec scans the controllers for every route and requires
each to appear in exactly one of two registries — *doctor-only clinical* or *reception-facing and
swept* — failing when a route appears in neither. That is `own-capability-enforcement.ts`'s proven
shape (Q24), already broken deliberately and watched to fail, applied to a second invariant.

Per-endpoint proof then becomes mechanical: a new route cannot merge unclassified; classifying it
reception-facing enrols it in the sweep automatically; classifying it doctor-only owes a paired test
that a `RECEPTIONIST` token gets **403 at the guard**, not a filtered response.

**The trap to avoid, and Phase 3 Q26 documented it the hard way: auditing Prisma `include`s is the
wrong audit.** A nested clinical include is not itself a leak — during a deliberate break
`describeQueue` fetched three clinical columns and leaked nothing, because it maps rows field by
field. The leak appeared only when the row was *also spread into the response*. The question is
never what a query selects; it is what reaches the wire, and only a behavioural sweep answers that.

**The same guard covers Q2's draft filter**, which is the same shape: a reader that forgets is
caught by the build rather than by review.

### Q14. Does reception see that a visit is in progress? — **RULED by the founder: no. Draft is visible to its author only.**

I had recommended a "notes started" flag on the queue — no clinical content, just a workflow fact,
and a reason not to interrupt. **His ruling is unambiguous and I am following it**: a flag about the
draft is still visibility of the draft, and the boundary is easier to hold when it has no
exceptions.

Recorded because it is cheap to overturn later if reception turns out to need it, and because the
alternative should be visible rather than silently discarded. Reception already sees
`IN_CONSULTATION` on the queue, which carries most of the same signal.

### Q15. What happens to a draft when the appointment is cancelled or no-showed? — **RULED by me: it survives, visibly, to its author.**

A `DRAFT` visit whose appointment turns `CANCELLED` or `NO_SHOW` is the transfers `LAPSED` problem
in another costume: something left open that no workflow will close.

Clinical content is never hard-deleted (CLAUDE.md), so the draft is kept and surfaced to its author
as an unfinished visit. Silently discarding typed clinical text because a queue status changed would
be the worst available resolution — and it would be invisible, which is worse than wrong.

### Q16. What would it take to test one screen on a real iPhone? — **His question. Answered here; his decision.**

Checked on 2026-09-02, not assumed.

**Direct answer to the framing "if it really is `--host` plus a URL": for the login screen and the
component gallery, yes — genuinely. For anything behind a login, no, and the reason is one line of
our own code rather than anything about Safari.**

**What already works, and it is more than expected.** The dev server proxies `/api` server-side, so
the phone only ever talks to Vite on 5173 and the API stays on `localhost:3000` needing no exposure.
And the app uses **no secure-context-only browser API** — no `crypto.subtle`, no service worker, no
`navigator.clipboard`, no geolocation, and there is no PWA manifest to fail. Those are the usual
reasons "it works on desktop but not on the phone", and not one of them applies here.

**The three steps.**

1. `npm run dev -- --host`. `vite.config.ts` sets `server: { port: 5173 }` with no `host`, so it
   binds loopback only; `--host` binds all interfaces and prints the LAN URL.
2. **A Windows Firewall inbound rule for 5173** on the private profile. Without it the phone times
   out with no error logged anywhere, which reads exactly like a mistyped IP address.
3. Phone and machine on the same network, client isolation off — most home routers are fine, most
   guest networks are not.

**And the part that is not obvious.** `auth.controller.ts:65` sets the refresh cookie
`httpOnly; Secure; SameSite=Strict`, and **`secure: true` is hardcoded, not conditional on
environment**. Safari will not store a `Secure` cookie delivered over plain `http://192.168.x.x`.
So over the LAN:

- login **appears to succeed** — the access token returns in the response body and lives in memory;
- the app works for **fifteen minutes**, the access token's TTL;
- the first page reload calls `/api/auth/refresh` with no cookie, receives 401, and logs the
  reviewer out.

That presents as *"Safari doesn't keep me logged in"* — a browser bug — when it is a cookie flag.

**So the split, which is what his decision turns on:**

- **Layout, RTL and typography: available today, three steps, no ruling needed.** The login screen
  and the component gallery need no session, and between them they exercise the 34 CSS
  logical-property utilities and the Arabic rendering that have never met WebKit.
- **Anything behind a login needs one more decision**, and I would not pick between these because
  one touches auth:
  - **a locally-trusted dev certificate** (`mkcert` plus `server.https` in Vite) — leaves
    `secure: true` untouched, which is the safer property; costs installing a CA on the iPhone once;
  - **making `secure` conditional on an environment variable** — one line, and a change to how auth
    cookies are issued, which CLAUDE.md says to ask about. A flag that can be off is a flag that can
    be off in production, so it would have to fail closed and be asserted by a test.

**My recommendation stands: do the three steps and look at the login screen and gallery before the
visit screen is written**, which is what he said he would do if it were cheap. It is the cheapest
possible version of a check that has been open across three phases, and every screen this phase adds
compounds it.

---

## 5. Schema changes

| Change | From |
|---|---|
| ~~`DRAFT` in `VisitStatus`~~ — **already present** since Phase 1 | Q2 |
| ~~Structured dose fields on `prescription_items`~~ — **already present** | Q8 |
| **A revision counter on `visits`** for compare-and-set | Q7 |
| `visits.last_saved_at`, or reuse `updated_at` — reuse unless a reason appears | Q4, Q5 |
| **No new table.** If one appears, a ruling went the other way | — |

**`prisma/sql/` next free number is 22**, checked against every branch rather than `develop` alone.

---

## 6. Definition of Done

Ticked against evidence, never recollection. An unticked box costs nothing.

**Clinical boundary**

- [ ] Every route in the product is classified doctor-only or reception-facing, and an unclassified
      route **fails the build** — proven by adding one and watching it fail (Q13)
- [ ] Every endpoint added here is in the sweep, or paired with a 403-at-the-guard test
- [ ] `clinical-leak-guard` passes with the new endpoints included, against real clinical content
- [ ] **A draft is invisible to everyone but its author** — proven with a second doctor's token and a
      reception token, against a draft containing sentinel text (Q2)
- [ ] Every reader of `visits` goes through the one shared draft filter, and a reader that does not
      fails the build

**The typing guarantee**

- [ ] **A visit survives a simulated crash** — typed, client killed with no cleanup, reopened, text
      present. A kill, not a logout (Q5)
- [ ] A failed autosave is visible and persistent, and the indicator never claims "saved" (Q4)
- [ ] Reopening a draft **says** it is resuming one, with a timestamp
- [ ] Two clients editing one visit: the second is refused with a message, not silently overwritten
      (Q7)

**Record integrity**

- [ ] Editing a `COMPLETED` visit writes a `visit_revisions` row **with a reason**, and the original
      values are recoverable from it (Q6)
- [ ] `visit_revisions` cannot be updated or deleted — the D5 trigger proven by attempting both
- [ ] A draft survives its appointment being cancelled, and its author can still see it (Q15)

**Attachments**

- [ ] Content is fetched **through the API** under `visits.readContent`, never a public or
      pre-signed URL. Proven by attempting the storage URL directly and being refused (Q11)
- [ ] A reception token cannot fetch attachment content
- [ ] Type is decided by **sniffing content**, not the declared MIME type — proven with an
      executable renamed `.pdf` (Q10)
- [ ] Over 10 MB is refused server-side, not only in the browser
- [ ] Downloads carry `Content-Disposition: attachment` (Q10)
- [ ] Archiving sets `archived_at`; no row and no stored object is destroyed
- [ ] Camera upload works on a real iPhone (Q12)
- [ ] `docs/SETUP.md` and `docs/DEPLOY.md` updated for the new service and variable, and SETUP.md
      re-run far enough to prove the new step

**WebKit** — see §8. Not a Phase 4 deliverable by default.

- [ ] At least one screen rendered on a real iPhone, with the result recorded

---

## 7. Checkpoints

Backend first, screen last: the founder's review time is the scarce resource, and backend
correctness is proven by tests.

1. **The route-classification guard** (Q13) — deliberately first, because it makes every later
   checkpoint's boundary self-proving instead of hand-audited. → **checkpoint**
2. **Visit write path, draft, autosave, the shared draft filter**, with the crash test and the
   author-only visibility tests. → **checkpoint**
3. **Prescriptions: service, endpoints, autocomplete.** → **checkpoint**
4. **Attachments: storage provider, upload, sniffing, gated download.** → **checkpoint**
5. **The visit screen** — one screen, progressive disclosure. The founder's eyes. → **checkpoint**
6. **Prescription printing and the attachment UI.** → **checkpoint**

---

## 8. What remains genuinely uncertain

- **WebKit, now across four phases.** `PHASE-1.md:381`: *"no part of this application has been
  rendered by WebKit."* `PHASE-2.md` repeats it twice. Verified again 2026-09-02: no Playwright, no
  Puppeteer, no `browserslist`, no browser job in CI. Concretely exposed: **34 CSS logical-property
  utilities** — a class that has already bitten once, `4b7e14a`, *"`inset-inline-*` is not a
  Tailwind utility — it generated no CSS"*, found by looking rather than by a test — and **15
  `type="date"` / `type="time"` inputs**, which on iOS are wheel pickers rather than text fields and
  are the likeliest place an Arabic RTL form breaks visibly. Q16 prices the cheapest first look.

- **Whether a doctor who forgets a sentence should have to file an amendment** (Q6). The ruling is
  made and coherent; whether it matches how he works is a question about him, not about the code.

- **Whether patient scans may lawfully sit in a third-party bucket** (Q11). An open legal question.
  The design keeps either answer a configuration change.

- **Virus scanning is a known gap** (Q10), flagged rather than half-built, in his own framing.

- **Phase 3's unbuilt items, inherited explicitly rather than folded in:** the patient detail
  **screen** (its backend exists, the screen does not); the **outstanding balance** and
  **appointment history** endpoints; and **the seed produces an empty queue** — recorded as actively
  false on 2026-08-31, since `generate.ts` emits no `ARRIVED`/`WAITING`/`IN_CONSULTATION`. That last
  one blocks visual review of anything queue-shaped, **including this phase's own entry point**, and
  is probably the first thing to fix.

- **`appointments.write` is still one capability doing two jobs** (Phase 3 Q25). The matrix change
  remains the founder's call.

- **The doctor's validated intent is a sample of one.** §1 rests on it entirely. Worth re-asking
  after the first week of real use.
