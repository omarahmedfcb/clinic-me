# Phase 5 design — services, procedures, charges, and the edge of inventory

**What this document is.** A design, produced on 2026-09-03 before any code, in answer to a scope
change the founder raised: *"the invoice is built at COMPLETE, not at booking."* It holds the
reasoning, the schema findings the reasoning rests on, and the alternatives that were considered and
rejected — because a decision without its rejected alternatives gets re-litigated by the next
session that only sees the conclusion.

**What it is not.** It is not a status section. Nothing here records what is built; that is read from
`gh pr list` and `git log`, per `CLAUDE.md`. What is recorded here is decisions, open questions and
their arguments, which do not go stale when a branch merges.

**Nothing in this document has been built.** Six decisions are the founder's and are listed
explicitly in section 7. Two further questions raised in the same conversation live in
`docs/PHASE-4.md` as **Q19** (payment can arrive before the invoice exists) and **Q20**
(`startConsultation` sends a WhatsApp message), and are referenced rather than duplicated here.

---

## 1. Four premise corrections

Each of these was assumed true when the scope change was framed. Each was checked against the
repository on 2026-09-03 and is not. They are first because three of the four change an answer.

### 1.1 `patient_due_minor` does not exist

Not on `payments`, not anywhere in the schema. The columns that exist on `payments` are
`service_price_minor`, `discount_amount_minor`, `amount_due_minor`, `amount_paid_minor`, and
`remaining_minor` — the last `GENERATED ALWAYS … STORED` per D7 and never written.

The name is worth recording rather than dismissing, because it is close to something real.
`prisma/schema.prisma:673` rules, in a comment on `insurance_policies`:

> **No money here.** No coverage percentage, ceiling or co-payment; those belong with the payer
> split on `payments`. A percentage here invites a service to multiply by it and store the result.

That payer split was designed, written down as a rule, and **never given columns**.
`patient_due_minor` is the name of a thing the design already intended and never built. Section 4.2
is where it gets built.

### 1.2 `Invoice` is already taken by SaaS subscription billing

`prisma/schema.prisma:1196` defines `Invoice` with `subscription_id`, `period_start`, `period_end`,
`overage_minor`, `eta_submission_id`, `eta_status`. That is clinic-OS billing *its own tenants* — the
subscription invoice the clinic receives from us, not the bill a patient receives from the clinic.

**A clinic-side invoice therefore cannot be called `Invoice` or `invoices`.** This is not a naming
preference. Two tables both meaning "invoice" in one schema is the kind of collision that produces a
correct-looking query against the wrong table, and the two have different tenancy semantics: one is
scoped to a tenant *as a customer of ours*, the other to a tenant *as a clinic*.

Names used throughout this document: **`visit_charges`** and **`visit_charge_lines`**.

### 1.3 `payments` has no application code at all

A search for `payment.create` across `src/` returns only Prisma's own generated client
documentation. The single real call site is `prisma/seed/seed-clinical.ts:234`.

So the money module is **schema-only**: tables, constraints, the D7 generated column, the
append-only `payment_adjustments` trigger — and no service, no controller, no DTO, no endpoint.

This matters for sizing. Section C is not "extend the payments module." It is "build the payments
module, and change its shape while building it."

### 1.4 Appointments carry no price snapshot

`appointments` has `service_id` and no price column. The only record of what an appointment costs is
a live join to `services.price_minor`, which is a mutable row.

Today nothing edits prices, so nothing has gone wrong. **Section A is precisely the feature that
starts editing them**, and on the day it ships, every past appointment's price silently becomes
whatever the service costs now. The old value is not recoverable, because it was never stored.

This is the one finding in this document that describes a live problem rather than a design choice,
and it is the argument in section 6.2 for pulling one column into Phase 4 regardless of how the
phasing is ruled.

---

## 2. A — services become clinic-managed

The clinic admin creates and prices services, rather than them arriving seeded.

### 2.1 Who can create and price

**Owner and admin only. Doctors none, reception none.**

Pricing is a commercial decision, not a clinical one. The doctor's pricing power is deliberately
confined to one bounded place — the ad-hoc line in section 3.2 — where it is flagged and reviewable.

**One capability, `services.manage`, not a create/price split.** A service without a price cannot be
booked or charged, so a role that may create but not price can only produce unusable rows. Splitting
the capability manufactures a state nobody wants.

### 2.2 What happens to appointments already booked when a price changes

**Two snapshots, not one, because they answer different questions.**

| Snapshot | Written | Means |
|---|---|---|
| `appointments.quoted_price_minor` | at booking | what reception **told the patient** |
| the charge line on `visit_charge_lines` | at COMPLETE | what the clinic **actually charged** |

They can differ, and the difference is the conversation that happens at the desk — *"you told me
three hundred."* Storing only the charge loses the clinic's own record of what was promised; storing
only the quote makes the invoice a fiction.

**The rule this implies, and it should be enforced rather than documented:** `services.price_minor`
is read **only to populate a new row**. No query for a past amount may join to it. A test-level guard
on that join is the mechanical form of this rule.

**Alternative rejected — versioning the service row** (a price-history table with effective dating,
and historical reads resolving against the date). Rejected because it answers *"what was this
service's price on 3 March"*, which nobody asks, at the cost of every price read becoming a temporal
join. The snapshot answers *"what did we charge this patient"*, which is the only question anyone
ever asks, and it answers it with a plain column read.

### 2.3 Deleted or deactivated

**Deactivated only.** `services.is_active` already exists, and the foreign key from
`appointments.service_id` makes deletion impossible without either orphaning history or cascading it
away — the latter forbidden outright by the never-hard-delete rule.

The live question is not delete-versus-deactivate; it is **what deactivation does to appointments
already in the diary.**

**Ruling proposed: nothing.** Future appointments booked on a now-inactive service keep their
snapshot and are honoured. Deactivation removes the service from the *booking* dropdown and from
nothing else. The UI warns *"N future appointments use this service"* and proceeds.

**Alternative rejected — refusing to deactivate while future appointments exist.** A clinic that
stops offering a service still has three of them booked next week and will still perform them.
Refusal makes the system disagree with the building, and the workaround is renaming the service to
"DO NOT USE", which is worse than either.

### 2.4 A consequence worth catching now

`ServiceType` is `NEW | CONSULTATION | FOLLOW_UP | PROCEDURE`, and **`CONSULTATION` is used by zero
seeded services** — a finding carried over from Phase 3 and still open. While services were seeded, a
dead enum value was invisible. Once an admin picks a type from a dropdown it is a user-facing choice,
and one of four options meaning nothing is a support question. The enum needs a review before A
ships, not after.

---

## 3. B — procedures recorded at COMPLETE

The doctor completes a visit and records what was actually done: items from the clinic's list, plus
ad-hoc ones. Normal in dentistry, aesthetics and surgery.

### 3.1 Does an ad-hoc procedure become a reusable service

**One-off by default, promotable by an admin.**

If ad-hoc entries silently become services, the catalogue accumulates typos, singular one-time
entries, and three spellings of the same procedure within weeks — the standard failure of any free
text field that writes into a controlled list. If they never can, the doctor retypes the same item
forty times and the catalogue never learns.

So: the line is one-off; **autocomplete draws from this clinic's own past ad-hoc lines**; and an
admin screen shows *"recorded ad-hoc 12 times"* with a promote action.

The autocomplete mechanism is **the one already ruled in `PHASE-4.md` Q8 for prescription items** —
free text with autocomplete from this clinic's own history. It is reused, not reinvented. A second
autocomplete with different semantics in the same product is two things to maintain and two
behaviours for the doctor to learn.

### 3.2 Can the doctor price an ad-hoc item

**Recommended: yes, and the line is provisional until reviewed. This is a controls decision and it is
the founder's** (see section 7).

Requiring admin approval *before* the invoice exists blocks the patient at the desk, waiting for
someone who is frequently not in the building. That is unusable in a clinic and will be routed around
within a week.

So: the doctor enters a price; the line carries `needs_review`; **the invoice is still produced and
settled**; the admin gets a queue of doctor-priced lines to confirm or adjust afterwards, using the
correction mechanism of section 4.3.

**Alternative, tighter, available if the founder prefers it:** doctors may only select catalogue
items, and ad-hoc lines are priced by reception before the invoice closes. Rejected as the
recommendation because it moves the pricing decision to the person who was **not in the room** and
does not know what was done — reception's price is a guess with more authority than the doctor's.

### 3.3 When the procedures do not match the booked service

This is the normal case, and it is the design telling us something rather than an exception to
handle.

**`appointments.service_id` is currently doing two jobs**: *how long does this take and where does it
fit in the diary*, and *what does this cost*. Those two were the same thing only for as long as one
appointment meant one service. B breaks the pairing permanently.

**The resolution, stated as a rule:**

> The appointment's service determines **duration and slot placement, and nothing else once the visit
> is COMPLETE.** The charge is the set of lines recorded at COMPLETE. **If no lines are recorded, the
> booked service becomes the single default line.**

The last clause is what keeps the common case free: a plain consultation with nothing added produces
a correct invoice with zero extra clicks. Any design where the ordinary visit requires the doctor to
re-enter what was already booked will be worked around by not completing visits.

Note the second-order effect: the slot engine keeps reading `services.duration_minutes` and
`buffer_minutes` and is entirely unaffected by any of this. The purity rule on
`modules/appointments/domain/` is not touched.

---

## 4. C — invoice generated at COMPLETE, with settlement

### 4.1 Which existing columns carry the offset, and the shape that replaces them

The premise correction in section 1.1 applies: the named column does not exist. But the deeper answer
is that **no column reshuffle solves this**, because the problem is not a name.

**`payments` today is one row that is simultaneously the invoice and the receipt.** It carries
`service_price_minor` and `discount_amount_minor` (invoice concepts) alongside `method`, `paid_at`,
`collected_by_user_id` and the confirmation fields (receipt concepts). One such row cannot represent
three procedures, and it cannot represent two part-payments taken in cash and then by Instapay.

**Three tables:**

| Table | Holds | One per |
|---|---|---|
| `visit_charges` | total, discount, payer split, status | completed visit |
| `visit_charge_lines` | snapshot name, unit price, qty, `source`, `needs_review` | procedure or material |
| `payments` | amount, method, status, who took it, when | money movement |

`payments` becomes a **receipt**: patient, appointment, amount, method, status, collector, timestamp,
confirmation fields. Price, discount and amount-due leave it for `visit_charges`. This is also
exactly what makes `PHASE-4.md` Q19's ordering expressible — a receipt can exist before a charge
does; an invoice row pretending to be a receipt cannot.

`visit_charge_lines.source` is an enum: `CATALOGUE | AD_HOC | MATERIAL`. Its purpose is section 5.

**A D7 ruling is required and it is the founder's** (see section 7). `remaining` becomes a property
of the charge, and it is a **sum across payment rows**. A `GENERATED ALWAYS … STORED` column cannot
express a cross-table aggregate. The options:

- **A view, `visit_charge_balances`** — recommended. D7's intent is *never recompute derived money in
  application code*, and a view honours that intent exactly while being structurally incapable of
  drifting from its inputs.
- **A stored column maintained by a trigger** — matches D7's letter (a column, not a query) but
  reintroduces the drift D7 exists to prevent, since a trigger can be bypassed by a bulk operation.
- **Application-side summation** — rejected outright; it is the thing D7 forbids.

The recommendation is the view. It is recorded as an open decision because D7 says "generated column"
in as many words, and quietly reinterpreting a numbered schema decision is how a rule stops meaning
what it says.

### 4.2 Insurance: does a covered patient's invoice split automatically

**Manual split in Phase 5. Automatic not until real policies have been seen.**

The blocker is factual rather than preferential: **there is no coverage rate anywhere in the schema.**
`insurance_policies` carries insurer name, policy number, policyholder name, `valid_from` and
`valid_to` — and the comment at `schema.prisma:673` quoted in section 1.1 says the absence is
deliberate, with the payer split belonging on the payment side.

Automatic splitting needs a coverage rate that varies **by service**, plus annual ceilings and
per-visit co-payments. Real Egyptian corporate and insurer policies do all three, and they differ
between insurers and between employer schemes with the same insurer. Modelling that before seeing a
few hundred real ones is guessing at a structure that is expensive to change once live clinic data
depends on it.

**The design:** `visit_charges.patient_share_minor` and `visit_charges.insurer_share_minor`, entered
by reception, defaulting to the whole amount on the patient. The desk gets the number it needs today,
and the clinic accumulates the evidence that says whether policies are regular enough to automate.
Claim submission stays Phase 6 or later — `ARCHITECTURE.md` already lists insurance claims as out of
scope.

This is the standing pattern for an unknown that is not ours to resolve: record it as an open
question and design so that either answer is a configuration change rather than a migration.

### 4.3 The doctor corrects the procedures an hour later

**The founder's position — a documented credit or addition, never a silent edit of a closed invoice —
is already the schema's position, and the enforcement already exists.**

`payment_adjustments` (`schema.prisma:951`) carries `adjustment_type`, `amount_minor`, a **`NOT NULL`
`reason`**, `actor_user_id`, `previous_status` and `new_status`; and
`prisma/sql/01-constraints.sql:143` installs an append-only trigger on it. A silent edit is not
discouraged by convention — the database rejects the operation.

**Extend the same shape to charges**: a closed `visit_charge` is never updated. A correction writes an
adjustment row referencing it, and a corrected line writes a new line that supersedes rather than
overwrites.

**One addition, and it runs against a common instinct: do not put a time window on corrections.** A
correction at ten minutes and one at ten days are the same act, and a window only teaches staff to
rush the first and telephone the admin about the second. The control that matters is the audit record
— who, when, why, and against which closed charge — not the clock.

### 4.4 Discounts

**Who:** reception up to a **tenant-configured ceiling** (an amount or a percentage); owner and admin
above it.

**Alternative rejected — admin-only discounts.** This is the rule that gets worked around at 6pm when
no admin is present, and the founder's own framing is the argument: *"if it isn't in the system it
happens outside it."* A discount taken outside the system is a cash difference nobody can explain
later. A ceiling that covers the daily "round it down to 500" case and escalates the rest keeps the
common event inside the system and the unusual one under review.

The ceiling is **tenant configuration**, not a constant in code — clinics differ, and a code change
per clinic is not a product.

**Is a reason mandatory: yes, and in the database.** `payments.discount_reason` exists today and is
**nullable**. Under the charge design the discount moves to `visit_charges`, and the reason should
carry a check constraint of the form `discount_amount_minor = 0 OR discount_reason IS NOT NULL`.

A required field enforced only by a DTO is a convention. The standing principle in this project is
that an invariant held up only by application code is unenforced, and belongs in the hardest layer
that can reject it.

**And the discount is a line with its own actor and reason, not a mutated total**, so that *"who took
two hundred off this invoice"* is answerable a month later without reading an audit log.

---

## 5. D — stock consumption, and where the line is drawn

### 5.1 The minimum version that serves C

**The founder's instinct is right and is adopted: the doctor adds a chargeable material as a line item
with a price, and no stock is decremented.**

The invoice needs a **description** and a **price**. Neither requires knowing how many are left on the
shelf. Inventory answers a different question — *when do I reorder, and who took three boxes* — which
no part of C consumes.

**One addition, at a cost of one column:** the `source` discriminator on `visit_charge_lines`
(`CATALOGUE | AD_HOC | MATERIAL`). `ARCHITECTURE.md` section 19 already specifies inventory's seam as
a new module that *"consumes `services` and `visits` via events, no schema coupling"*. With the
discriminator, a future inventory module subscribes to `VisitCompleted` and reads the material lines.
Without it, material lines are indistinguishable from procedure lines, and inventory's first task
becomes data archaeology across live clinic history.

**One control point:** section 3.2's doctor-pricing should **not** extend to materials. Materials are
where over-charging is least visible to the patient, and unlike a procedure, a material has an
objective cost the clinic already knows. Materials come from a small admin-priced table — name
(Arabic and English), unit, `price_minor`, `is_active`.

**Not `services`.** A material has no duration and is not bookable; adding it to `services` pollutes
the booking dropdown and gives the slot engine rows it must learn to ignore. A separate small
`chargeable_materials` table is fewer moving parts than an `is_bookable` flag threaded through every
existing booking query.

### 5.2 What full inventory would cost, stated explicitly

**Schema — roughly seven tenant-scoped tables**, each requiring RLS policies, audit triggers and seed
data: `stock_items`, `stock_batches` (expiry and lot number are not optional for medical
consumables), `stock_movements` (an append-only ledger), `suppliers`, `purchase_orders`,
`stock_counts` with variance rows, and `stock_locations` once there is more than one room.

**The hard parts are not the schema:**

- **Negative stock policy.** The shelf says zero and the doctor used one. Block the invoice, or allow
  and flag? Blocking makes clinical reality wait for data entry.
- **Unit conversion.** A box of 100 gloves, a single glove, a 5ml vial drawn twice.
- **Wastage and breakage**, which are consumption with no charge attached.
- **Expiry alerts**, which are the main reason a clinic would want this at all.
- **Reconciliation** — the periodic count where the system says 40 and the shelf has 37, and a human
  must resolve a discrepancy the system cannot explain.

**The real cost is operational, not engineering.** An inventory is only correct if **every**
consumption is recorded, including the many that are never billed. A clinic that records materials
only when charging for them has an inventory that is permanently and unpredictably wrong. Staff stop
trusting it within a month, and it becomes a second paper system running beside the one this product
exists to remove — which is a worse outcome than not having it.

**Rough size:** three to four weeks of build, plus a permanent daily discipline burden on the clinic,
against roughly two days for the line item. `ARCHITECTURE.md` lists inventory as out of scope and that
should stand.

---

## 6. Phasing, and where this design disagrees with the founder

**The founder's read:** A and B in Phase 4, C in Phase 5 with payments, D later or never.

**This design's position:** **A in Phase 4. B *and* C together in Phase 5. D's line item inside C.
Full inventory unscheduled.**

### 6.1 The argument against B in Phase 4

**B cannot be built before C's tables exist, because B's output *is* charge lines.**

Putting B in Phase 4 leaves two possibilities and both are bad:

1. Procedures are written into a table that nothing reads, because the invoice that would read it is
   a phase away. Untested against its actual use — which is the exact shape of the
   `appointments.queueActions` capability that sat wired to nothing until a founder review found it.
2. `visit_charges` and `visit_charge_lines` get built in Phase 4 after all, which is moving C forward
   while calling it something else, and it lands the largest schema change of the project in the
   phase whose Definition of Done is about a clinical screen.

B and C are one feature with two halves — the half that records what was done and the half that bills
for it. Splitting them across a phase boundary buys no earlier value and costs a schema revision.

A genuinely does belong in Phase 4: it is a CRUD screen, it unblocks everything downstream, and it
closes the section 1.4 problem before that problem can produce wrong history.

### 6.2 One column that should move regardless of the ruling

**`appointments.quoted_price_minor` belongs in Phase 4 whichever way the phasing goes.** One column
and one write at booking.

Every day without it is a day of appointments whose price is a live join to a mutable row. That is
harmless only while nobody edits prices — and **A is the feature that starts editing them.** The
moment an admin changes a price, every prior appointment's price becomes retroactively wrong, and it
is unrecoverable, because the previous value was never written anywhere.

### 6.3 A scope reality worth naming before the phase is planned

Given section 1.3 — `payments` has no application code — Phase 5 as now scoped is: charges, lines,
settlement against prior payments, discounts with ceilings, the payer split, adjustments, and the desk
screens for all of it.

**That is the largest phase in the project, larger than Phase 3.** It is better to decide that with
the number in view than to discover it in week three.

---

## 7. The six open decisions, awaiting the founder's ruling

Nothing below should be built until it is ruled. Each names the recommendation so that agreeing is one
word.

| # | Decision | Recommendation | Where argued |
|---|---|---|---|
| 1 | **Phasing.** A in Phase 4, B and C together in Phase 5 — against the founder's A+B in Phase 4 | as stated | section 6 |
| 2 | **Ad-hoc pricing control.** May the doctor price an ad-hoc line, flagged `needs_review`, or may only reception price it? | doctor prices, flagged | section 3.2 |
| 3 | **D7 and the charge balance.** A view, a trigger-maintained column, or a reinterpretation of D7? | a view | section 4.1 |
| 4 | **Discount ceiling.** What may reception discount without escalation, as an amount or a percentage? | tenant-configured, non-zero | section 4.4 |
| 5 | **Abandoned pre-payment.** Money taken, patient never attends — refund, clinic credit, or forfeit? | none offered; this is local practice | `PHASE-4.md` Q19 |
| 6 | **Is the your-turn message always, or a clinic setting?** It decides whether `PRICING.md`'s 0.25 per visit stands or becomes 1.00 | none offered; commercial | `PHASE-4.md` Q20 |

Decisions 5 and 6 arise from the two carried-forward items and are argued in full in `docs/PHASE-4.md`
**Q19** and **Q20**. They are listed here because they gate this design: Q19 decides what an unsettled
appointment means, which the charge schema must express, and Q20 changes the per-visit message budget
by 29% on the bundled figure.

---

## 8. Where the rest of this lives

- **`docs/PHASE-4.md` Q19** — payments can be recorded against an appointment at any time, and
  COMPLETE produces the charge that settles against them. Why `amount_due_minor` means nothing before
  an invoice exists, and why it must therefore leave `payments`.
- **`docs/PHASE-4.md` Q20** — `startConsultation` sends an outbound patient message. The queued-intent
  design, why the transition must not be blocked by a failed send, why the failure must reach
  reception rather than a log, why retry policy is per message type, and the confirmed but under-rated
  line in `PRICING.md`.
- **`docs/SCHEMA-DECISIONS.md`** — D7 (derived money) and D5 (append-only tables). Both are
  load-bearing here and neither is changed by this document.
- **`docs/ARCHITECTURE.md`** section 19 — the inventory seam this design deliberately leaves intact.
