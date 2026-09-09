# Phase 5 — the build order

**What this document is.** A proposed order of pull requests taking Phase 5 from ruled to built, with
the deliverable, the guard that finishes each one, and an estimate. Produced 2026-09-09, the day
Phase 4 closed, against `develop` at `96c990b`.

**What it is not.** It is not a status section and must never become one. Nothing here records what
is built; that is read from `gh pr list` and `git log`, per `CLAUDE.md`. There are no ticks beside
these pull requests, deliberately — a tick is the one thing here that would go stale.

**The rulings are not reopened.** `PHASE-5-DESIGN.md` §7 carries seven decisions, all ruled by the
founder on 2026-09-03. This document decides only the order they are built in and what proves each
one done. Where this plan disagrees with the design it says so out loud and leaves the decision to
the founder; there is one such place, in §2.

---

## 1. What the tree actually holds

Checked against `develop` at `96c990b` and against every branch via `git log --all -- <path>`, not
against any document.

| | What exists |
|---|---|
| **Built and load-bearing for this phase** | `visit_procedures` with `unit_price_minor`, `quantity` and a `source` enum (Phase 4 D29); `appointments.quoted_price_minor` (the price snapshot); visit completion with its state machine; `insurance_policies` and the whole `modules/insurance` backend |
| **Exists and is not what the name suggests** | `Invoice` — SaaS **subscription** billing, per `PHASE-5-DESIGN.md` §1.2. The clinical document cannot reuse that name |
| **Exists with no application code** | `payments`, including a `GENERATED` `remaining_minor` column (D7) |
| **Does not exist** | `visit_charges`, `visit_charge_lines`, `chargeable_materials`, any coverage rate, any per-clinic patient number, any settlement code |

**Two facts shape everything below.**

**First: Phase 4 built B.** `PHASE-5-DESIGN.md` §6.1 argued that procedures must *not* be built in
Phase 4, because "procedures are written into a table that nothing reads" — and Phase 4 built them
anyway, in PR 4. That argument was not wrong; it was overtaken. The consequence is concrete and it is
the first thing this phase must settle, in §2.

**Second: `payments` is simultaneously an invoice and a receipt.** It carries `service_price_minor`
and `discount_amount_minor` beside `method`, `paid_at` and `collected_by_user_id`. One such row
cannot hold three procedures and cannot hold two part-payments in cash and then Instapay. Splitting
it is the largest change in this phase and everything downstream waits on it.

---

## 2. The one place this plan does not simply execute the design

**`visit_procedures` already exists, and `visit_charge_lines` is specified to hold the same
information.** The design wrote both because it assumed neither existed yet. Now one does, carrying
live seeded data, a partial unique index and a Phase 4 D-entry.

Three ways forward, and **this is the founder's call, not mine:**

1. **Charge lines are derived from procedures at completion** — `visit_procedures` stays the doctor's
   record of what was done; completion snapshots each row into `visit_charge_lines` with its name and
   price frozen. Two tables, one direction, and the snapshot rule the project already applies to
   `quoted_price_minor`. Costs a copy.
2. **`visit_charge_lines` replaces `visit_procedures`** — one table, a migration that moves live rows,
   and D29 rewritten. Cheapest to read afterwards, most expensive to get wrong.
3. **`visit_procedures` gains the charge columns** — no new table; but then the doctor's clinical
   record and the clinic's billing record are one row, which is the mistake `payments` is currently
   an example of.

**This plan is written assuming (1)**, because it is the only one of the three that is reversible and
because it matches how this project already snapshots money. If the founder rules otherwise, PR 2 and
PR 3 change shape and nothing after them does.

---

## 3. Which rulings this phase carries

Five of the seven. **Rulings 6 and 7 are Phase 6**, not this phase: ruling 6 is the your-turn message
(a per-clinic setting, default OFF) and ruling 7 is the per-message-type retry policy, already
recorded in `PHASE-4.md` Q20 where Phase 6 will look for it. Neither is billing.

---

## 4. Estimates, and what they measure

**Stated in minutes, from Phase 4's measured times**, as instructed — and the measurement needs its
caveat stated with it or the numbers will be read as something they are not.

The figures are **merge-to-merge intervals within a continuous working run**, taken from Phase 4's
2026-09-08 and 2026-09-09 sequences:

| Shape of pull request | Phase 4 examples | Observed |
|---|---|---|
| Backend only, against a ruled design | 7b, 7e, 7h, 7i, 7j, PR 5 | **15–30 min** |
| One screen plus its backend | 7f, 7g, 7d, PR 1, PR 4 | **26–59 min** |
| Several items in one pull request | consultations + attachments + Playwright | **~115 min** |
| Anything including investigation before the first commit | 7a, 7l (with the Q47 dataset inspection) | **130–334 min** |

**What they exclude, and it is the whole constraint:** the founder's review time. Phase 4's own plan
recorded the same caveat about the same kind of figure — *"they measure build-and-verify against a
ruled design, not the review time that is the actual constraint."* A screen-carrying pull request
below may take 40 minutes to build and wait days to be looked at. **These numbers are not a schedule.**

A second exclusion worth naming: every figure above is for work whose design was already ruled. §2 is
not ruled. If it goes to option (2), PR 2 carries a data migration over live rows and none of these
numbers apply to it.

---

## 5. The order

**1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10.**

Schema before service before screens, as `CLAUDE.md` requires, with the insurance registry first
because the founder placed it there and because PR 6 needs it.

---

### PR 1 — the insurance registry

**Delivers** what Phase 4's 7c was withdrawn to make room for: the company registry reception picks
from. **~45 min.**

Built on the existing `insurance_policies` model, extending rather than replacing it, with the legacy
free-text `insurerName` staying readable rather than migrated away.

- **Clinic admin:** an insurance companies list and form — name, type (insurer / TPA / corporate
  contract / government), contract number and dates, contact person, phone, email, claim submission
  method, payment terms in days, prior-approval required, active flag.
- **Reception:** a patient's policy names a company **from that list** — member number, plan, card
  expiry, primary or secondary. A patient may hold more than one.

**The two money fields — default coverage percentage and copay — are excluded**, as ruled. Not
deferred by omission: `schema.prisma` on `InsurancePolicy` says *"No money here… A percentage here
invites a service to multiply by it and store the result"*, and §4.2 of the design makes the payer
split manual **because** no coverage rate exists. Adding the fields here would make the split look
automatable while nothing computes it.

**Guard: a policy cannot name a company from another tenant, and the refusal is a 404 rather than a
403.** Proven by pointing a policy at a company in a second seeded clinic and watching the tenant
extension refuse it — then removing the scope and watching the test fail.

**Why first:** PR 6's payer split has no list to split against without it, and it is the one pull
request in this phase that touches no money.

---

### PR 2 — the charge tables, and the balance view

**Delivers** the schema C rests on. **~40 min**, and the estimate assumes §2 resolves to option (1).

- `visit_charges` — total, discount, payer split, status. One per completed visit.
- `visit_charge_lines` — snapshot name, unit price, quantity, `source` (`CATALOGUE | AD_HOC | MATERIAL`),
  `needs_review`.
- `chargeable_materials` — name (Arabic and English), unit, `price_minor`, `is_active`. Admin-priced,
  and deliberately **not** in `services`: a material has no duration and is not bookable, and putting
  it there pollutes the booking dropdown and gives the slot engine rows it must learn to ignore.
- `visit_charge_balances` — **a view, not a generated column.** Ruling 3, which amends D7 so the
  principle reads *database-computed* rather than specifically `GENERATED`. The reason is structural:
  the balance is a sum across payment rows, and `GENERATED ALWAYS … STORED` cannot express a
  cross-table aggregate.

**Guard: the balance cannot drift from its inputs, because nothing can write it.** Proven by
attempting an update against the view and watching Postgres refuse, and by inserting a payment
directly and watching the balance move with no application code involved. The contrast to record is
the one D7 exists for: application-side summation is what this forbids.

**Why second:** PR 3 and everything after write into these tables.

---

### PR 3 — completion writes the charge

**Delivers** B joined to C: completing a visit produces a charge with its lines. **~35 min.**

Each `visit_procedures` row is snapshotted into a charge line — name and unit price frozen at
completion, never re-joined to `services.price_minor` afterwards. That is the same rule
`appointments.quoted_price_minor` already follows, and the reason is the same: the moment an admin
edits a price, every prior charge would otherwise become retroactively wrong and unrecoverably so.

A doctor-priced ad-hoc line carries `needs_review` and **the invoice proceeds and settles anyway**
(ruling 2). The founder's reason is recorded and worth keeping in view while building it: *"pushing
the price to reception moves the guess to someone who wasn't in the room."*

**Guard: a completed visit's charge line never changes when the service's price changes.** Proven by
completing a visit, editing the service price, re-reading the charge, and watching the line hold —
then re-joining the line to `services` and watching the test fail.

---

### PR 4 — `payments` becomes a receipt

**Delivers** the split the design calls the largest change in the phase. **~60 min.**

`service_price_minor`, `discount_amount_minor` and the amount-due concepts leave `payments` for
`visit_charges`; what stays is a money movement — patient, appointment, amount, method, status,
collector, timestamp, confirmation fields. Settlement attaches payments to charges.

**This is what makes `PHASE-4.md` Q19 expressible**: a payment can arrive before the invoice exists.
A receipt can precede a charge; an invoice row pretending to be a receipt cannot.

**Guard: a payment taken before the visit is completed settles against the charge when it appears,
and is never orphaned.** Proven by taking a payment against an appointment with no visit, completing
the visit, and asserting the balance — then breaking the attachment and watching an unsettled payment
show up as a discrepancy rather than as silence.

**The `remaining_minor` generated column on `payments` is removed here**, and the D7 amendment is
what permits it. Removing it in the same pull request that moves the concept keeps the reason and the
change in one diff.

---

### PR 5 — discounts, with the ceiling as a constraint

**Delivers** ruling 4. **~30 min.**

Reception discounts up to a tenant-configured ceiling; owner and admin above it. The default ceiling
is **10% or 50 EGP, whichever is lower** — which, as the founder ruled when he read it back, is *two
settings and a `LEAST`, not one number*. So the tenant carries a nullable percentage and a nullable
minor-unit amount, and the effective ceiling is the lower of those that are set.

**The 50 EGP cannot be stored as EGP.** `CLAUDE.md` forbids a column named or formatted as a
currency; currency lives in `tenants.currency`. It is **5000 minor units applied as a default at
tenant creation in that tenant's own currency**, never a constant the discount check reads.

**Guard: the ceiling is a `CHECK` constraint, not a DTO rule** — ruled explicitly, and the
distinction is the one this project keeps relearning: a service-layer check passes on a machine where
the migration was never applied. Proven by writing an over-ceiling discount directly through the
client and watching Postgres reject it.

---

### PR 6 — the payer split, manual

**Delivers** §4.2. **~35 min.**

A covered patient's charge splits between patient and payer **by hand**, against the registry from
PR 1. Automatic splitting is **not** built, and the blocker is factual rather than preferential:
there is no coverage rate anywhere in the schema, and real Egyptian corporate and insurer policies
vary the rate by service, add annual ceilings and add per-visit co-payments. Building automation
against a rate nobody has entered would be building a guess.

**Guard: the two halves of a split always sum to the charge total, at the database.** Proven by
writing a split that does not and watching it refused.

---

### PR 7 — the admin review queue

**Delivers** the other half of ruling 2. **~25 min.**

Every `needs_review` line, listed for admin, with the visit and the doctor who priced it. Backend
plus one screen.

**Guard: a line leaves the queue only when a decision is recorded against it, never by being edited
out.** Medical and financial records are never hard-deleted (`CLAUDE.md`) — a resolved line keeps its
history.

---

### PR 8 — the desk

**Delivers** the screens reception actually works in: a visit's charge, settlement, part-payments,
receipts. **~60 min, and this one waits for the founder's eyes.**

Excluded from any standing merge authorization, like every screen-carrying pull request: opened, CI
green, handed over as `npm run preview -- --pr <n>`.

**Guard: reception can settle a charge and can see no clinical content while doing it.** The existing
`clinical-leak-guard.integration.spec.ts` sweep is extended to cover the new charge endpoints — a
charge line's snapshot name is a service name, not a diagnosis, and the sweep is what keeps that true
as the payload grows.

---

### PR 9 — the patient file number

**Delivers** the item Phase 4 §4d carried into this phase. **~30 min.**

Sequential per clinic, and it is a numbering policy before it is a migration: where the sequence
starts, whether it is ever reused, and whether it is printed on a card the patient keeps. Q45's
printed patient block currently prints a stable reference derived from the patient's UUID, which is
honest and is not what a receptionist reads down a phone.

**Why here rather than earlier:** receipts are the first document where the number is load-bearing,
and PR 4 and PR 8 are what produce receipts.

**Guard: two patients registered concurrently in one clinic never receive the same number, and
numbers do not collide across clinics.** Proven with a concurrent insert, which is the only way this
particular bug appears.

---

### PR 10 — clinic credit

**Delivers** ruling 5. **~40 min.**

An abandoned pre-payment becomes clinic credit by default, refundable on request, never forfeit. The
founder's reason for the default: forfeit is *"the kind of rule that ends up being overridden manually
every time — which means it isn't the rule."*

**One design question is genuinely open and belongs here rather than to PR 4**, as the design records:
credit is a patient-level balance that outlives the appointment it came from, so it is either a
`patient_credits` ledger or an unallocated `payments` row that later attaches to a charge. That
choice should be made before this is built.

**Ruling 5 also carries a question for the pilot doctor**, and it is still open: whether clinic credit
is what an Egyptian outpatient clinic actually does at the desk. The ruling is what gets built, so
nothing is blocked — but the answer is worth having before the code sets.

---

## 6. What this phase deliberately does not contain

**Full inventory.** `PHASE-5-DESIGN.md` §5.2 prices it at roughly seven tenant-scoped tables, each
with RLS policies, audit triggers and seed data. What C needs from it is a description and a price,
which is the `MATERIAL` line in PR 2. The `source` discriminator is what lets a future inventory
module subscribe to completion and read material lines without data archaeology across live history.

**Claims.** Egyptian insurers offer a portal each plus paper; modelling a claim now builds an
integration nobody can use.

**Automatic coverage splitting.** See PR 6.

**Anything from the Egyptian drug dataset.** `PHASE-4.md` §4d: blocked on licensing, removed rather
than deferred.
