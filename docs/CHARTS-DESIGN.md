# Specialty charts (release item C-charts)

Design only. **No code until the founder rules on §7.** Builds on `TEMPLATES-DESIGN.md` (F1–F6) and `ARCHITECTURE.md` §20.

## 1. The ruling (founder, 2026-11-11)

Specialty charts are in this release: three, in this order, each its own PR and preview.

1. **Dental chart (odontogram)**, for `DENTISTRY`.
2. **Paediatric growth charts** (weight, height, head circumference on WHO percentiles), for `PAEDIATRICS`, from the
   section's existing numeric fields across the patient's visits.
3. **A generic trend chart over visits** for any numeric field of a specialty section, on the past-visit view and the
   patient file, for every specialty.

**Out of scope, named for the next release:** body maps (dermatology, orthopaedics) and the antenatal visit table.

**Ruled 2026-11-12:** the growth-chart engine reads its reference tables from swappable data files, with source, version
and licence named in each file's header. The WHO tables ship only once WHO's written permission is on file, and the
module refuses to plot with no table rather than fall back silently (§5.2).

The engine gains a **`chart` field type**, so a chart is a component bound to a section, with no schema change per
chart. The two standing rules hold: charting is English, an LTR island in the RTL screen; a specialty switches fields
on, never copies the product.

## 2. What exists today, and three premise corrections

- **Field types** are `text, long, number, choice, yesno, date` (`apps/api/src/modules/section-templates/section-fields.ts:5`).
  The same `FIELD_TYPES` list governs a doctor's *own* fields, so adding `chart` there would let a doctor add a chart
  as an own field. `chart` must be a default-only type (§3).
- **Section storage** is `visit_specialty_sections.fields_as_used` + `field_values` (jsonb), snapshotted at open, corrected
  through F4 revisions. A chart *value* stored in `field_values` inherits snapshot, correction, append-only trail and
  print with no new mechanism.
- **Paediatric numbers exist twice:** as section default fields `weight`, `height` and `head_circumference`
  (`20261103140700_section_templates`, lines 100–102), and as `visits.vitals` `weightKg`, `heightCm` and
  `headCircumferenceCm` (`apps/web/src/domain/vitals.ts`). **Ruled 2026-11-12 (Q15):** vitals is the single source;
  PAEDIATRICS v2 removes the three section fields; the growth chart reads vitals and records nothing.
- **Dentistry today** has "teeth involved, FDI" as typed text (§4 of TEMPLATES-DESIGN: "until then the FDI numbers are typed").
- **Patient birth date and sex:** `patients.date_of_birth` is nullable; `patients.gender` is a nullable *free-text*
  column. Intake requires `MALE`/`FEMALE` (`patients.dto.ts:135`, `@IsIn`), but rows recorded before D26 can be `NULL`.
- **No chart library** is in `apps/web/package.json`. Every component below is hand-written SVG unless the founder
  approves a dependency (§7 Q1).

**Correction 1 — "the patient file" is the doctor's record, not the patient card.** There are two screens:
`/patients/:id` (`PatientDetailPage.tsx`), which reception uses and Q18 keeps free of clinical content, and
`/visits/patients/:id` (`MyPatientRecord.tsx`), the doctor's own record. Trends and growth go on the second. Putting a
chart on the first would show clinical values to reception.

**Correction 2 — `treatment_plans` exists, and it is not a dental plan.** `TreatmentPlan` / `TreatmentPlanSession`
(init migration) are a *session-count* plan: title, total and completed sessions, planned dates. Nothing in the API
writes them. `clinical.service.ts:94` only lists active ones in the clinical summary. A dental plan is per tooth and
per procedure, with prices. Reusing those tables would change what the summary shows and fit the dental shape badly
(rejected, §4.6).

**Correction 3 — "no schema change per chart" holds for recording, not for the dental treatment plan.** The odontogram's
findings at a visit are section values, so no table is needed. Growth and trends are reads. But a treatment plan
**outlives the visit**: an item planned on visit 1 and done on visit 4 belongs to the patient, not to either visit's
section. It needs one table pair, once (§4.6). This is the founder's call (§7 Q4).

## 3. The `chart` field type

A chart field is `{ key, label, type: "chart", component, componentVersion }`. `component` is from a fixed vendor list
(`odontogram`, `growth`); `componentVersion` pins what the component means (for example the condition list), and it is
snapshotted in `fields_as_used` like any other definition.

| Rule | Recommendation | Rejected, and why |
|---|---|---|
| Who adds a chart field | **Vendor defaults only.** Own-field DTOs refuse `chart` (a second list, `OWN_FIELD_TYPES`). | Own chart fields: the component is code, not a label; nothing for a doctor to define. |
| Value | `odontogram` stores a value (§4.2), validated in `section-values.ts` by a per-component validator. `growth` **stores none**; it reads the visit's vitals (Q15). | Growth storing its own copy of weight/height: two places for the same number, and they would disagree after a correction. |
| Own-copy screen | A default chart field may be **hidden or moved**, never edited, like every default field (F2 trigger unchanged). | — |
| Trends (chart 3) | **Not a field.** Every `number` field gets a trend view automatically (§6). | A `trend` chart field per section: the ruling says "any numeric field, every specialty", which a field the doctor must add would not deliver. |

**Getting the field onto existing copies.** Adding a chart to `DENTISTRY` and `PAEDIATRICS` defaults is **version 2** of
those templates. A doctor with no copy gets v2 at once, because a section opens from the latest default. A doctor who
already made a copy stays on v1. TEMPLATES-DESIGN §10.6 ruled that adopting a newer version "is built with the first
version 2, after the rollout". **This is that version 2, before the rollout.**

- **Recommended:** build the adoption offer now, narrowly: the own-copy screen shows "a newer version adds: Dental chart" with
  one button. The button rebuilds the copy on v2 and keeps the doctor's hides, order and own fields. It is offered, never
  applied silently, which honours §5.
- **PAEDIATRICS v2 also removes** `weight`, `height` and `head_circumference` (Q15). The offer names the removal as
  well as the addition ("adds: Growth chart; removes: Weight, Length/height, Head circumference, now read from vitals").
  Adopting drops those fields from the copy; sections already opened on v1 keep their snapshot and values. Nothing in
  production holds them, because F is not deployed yet.
- Rejected: appending the field to existing copies by migration (that is a silent application, which §5 forbids); or
  attaching charts to the specialty outside the field list (this bypasses the snapshot, so a print would no longer be
  "as written").

## 4. Dental chart (odontogram)

**4.1 Numbering.** FDI two-digit. Permanent 11–18, 21–28, 31–38, 41–48 (32); primary 51–55, 61–65, 71–75, 81–85 (20).
The chart shows **permanent, primary, or mixed**, chosen per visit and stored in the value. Mixed is the ordinary
case at 6–12 years. Tooth numbers are LTR, always.

**4.2 What is recorded.** Per tooth, *tooth-level* conditions; per surface, *surface-level* conditions. Five surfaces:
M, D, O/I (occlusal on posterior teeth, incisal on anterior), B/F (buccal/facial), L/P (lingual/palatal). The value is
`{ dentition, teeth: { "16": { tooth: ["CROWN"], surfaces: { M: ["CARIES"], O: ["FILLED"] }, note? } } }`. A tooth
absent from the map has nothing recorded, which is different from `SOUND` (no blank-means-healthy, the same lesson as
`allergiesReviewedAt`).

**4.3 The condition list (v1, proposed, English, vendor-owned under `componentVersion`):**

| Level | Conditions |
|---|---|
| Surface | Caries · Filled · Fractured · Sealant |
| Tooth | Sound · Missing · Crown · Root canal treated · Implant · Bridge abutment · Pontic · Impacted · Unerupted · Mobile · Retained root · Extraction indicated |

"Extraction indicated" is a finding. *Doing* the extraction is a plan item (§4.6). "Retained root" was added by the
founder (Q5, 2026-11-12). A dentist's reading is being arranged; building does not wait for it, and its changes arrive
as `componentVersion` 2.

**4.4 Each visit records a full chart, pre-filled.** Opening the chart on a new visit copies the patient's **latest
completed** dental chart; the dentist changes what changed; the value stored is complete.
- Rejected: storing only changes. A print or a past visit would then need every earlier visit to be shown "as written",
  and a correction to visit 2 would silently change visit 5's picture.
- The pre-fill reads under the existing visit-content read rule, so another doctor's earlier chart is used only where
  that doctor's visit text could already be read.

**4.5 Snapshot and correction: F3/F4 unchanged.** The value sits in `field_values`, so a correction is an F4 revision with
a reason, under `mayCorrectRecord`, own visit only (`NOT_YOUR_VISIT`, ruled 2026-11-11), with the previous value in the
revision row. Correcting visit 2 never rewrites visit 5, because visit 5 holds its own full copy (§4.4).

**4.6 The treatment plan: one table pair, not reuse of `treatment_plans`.**
- `dental_plan_items (id, tenant_id, patient_id, tooth, surfaces[], service_id, price_minor, currency, status, planned_visit_id, done_visit_id, …)`
  with statuses `PLANNED → DONE` or `PLANNED → CANCELLED`, and `dental_plan_item_events` (append-only, D5 trigger):
  each change with actor, visit and reason. Nothing is deleted; a mistaken "done" is reversed by an event with a reason.
  Branch is derived from the planning visit, and the audit trigger learns it, as with the other child tables.
- **Price is snapshotted when the item is planned**, from `services.price_minor`, with `tenants.currency`, as integer minor
  units. A later price change does not alter a quote already given. The doctor may re-price an item on the plan (an event).
- **Marking done adds a `visit_procedures` row on that visit** (source DOCTOR) for the item's service, carrying the
  **item's snapshot price** in `unit_price_minor`, never the service's current price (Q6, ruled; proven by breaking). That is how
  it reaches the charge, through the path payments already use. Rejected: a plan that never touches billing.
  The desk would then have to re-enter what the dentist already recorded.
- Endpoints and DTOs are doctor-only (clinical content): tooth plus procedure is clinical. Reception keeps seeing only
  the procedures and charge it already sees.
- Rejected: reusing `treatment_plans`. Its shape (title, session counts) has no tooth, service or price. Its rows
  appear in the clinical summary as "active plans", and the dental item would be bent to fit.

**4.7 Printing.**
- **Report sheet:** the odontogram as SVG (drawn small), followed by a findings list ("16 — Crown; M: Caries; O: Filled"),
  in the section's place (after the diagnosis, before the plan), from the snapshot. A tooth with nothing recorded is not
  listed.
- **Treatment-plan sheet (new, fifth sheet):** open items by tooth, service, snapshot price, a total and the currency.
  This sheet is a quote the patient takes home, so the boundary in `ARCHITECTURE.md` §20 / D20 applies. Recommended: the frame
  (title, totals, currency, clinic letterhead) follows the print language as the other sheets do; tooth numbers and
  conditions stay English and LTR; the service name uses `name_ar` or `name_en` by print language (§7 Q7).
- **Ruled 2026-11-14, replacing the recommendation above: the plan sheet is Arabic, the exception to D45.** It is a
  patient document, not a clinical one. Its frame (title, headings, planned/done, totals, currency, letterhead) is Arabic
  and right to left; service names use `name_ar`, with `name_en` as fallback; FDI numbers and condition terms stay English
  and LTR. It lists planned and done items, the total counting planned ones only. The clinical report sheet is unchanged,
  and a per-clinic print language (D20) remains a later release.

**4.8 Own-copy screen.** May hide or move the chart field. May not edit the condition list, add conditions or change
surfaces in v1. Own conditions would need the F6 treatment, and nobody has asked for them yet.

**4.9 Operator (F6).** Unchanged: the operator sees no chart value, tooth, plan, price or patient. A chart field is a
default, so it never appears among "fields doctors added". Nothing new to show.

## 5. Paediatric vaccination record (V), replacing the growth charts (ruled 2026-11-14)

**5.1 What it is.** One page per child, opened by a "Vaccinations" button on the paediatric section and on the doctor's
patient record. It lists every dose of the compulsory schedule, one row each: the vaccine, its due date (computed from the
date of birth, editable), "given" with the date given, where it was given (this clinic, a MoH health office, elsewhere;
default this clinic), and the next dose's date where the schedule has one. Every save is kept: each row shows who saved it
and when, over an append-only trail. Doctors write; reception reads. An overdue indicator shows on the page and on the
paediatric section. No printed card in this release.

**5.2 The schedule is a data file, and the only place the compulsory list lives.** `egypt-schedule.ts` (data only) holds a header
(source, publication, version, citation) and two lists, compulsory doses and recommended optional vaccines, each with
Arabic and English names and ages. A Ministry change is a new file version, not code. Due dates are computed at read time
from the file and the child's birth date, so children already recorded pick up a new dose as due; nothing per child is
stored until a doctor saves a row.
- **Source:** *VACSERA vaccination schedule poster, retrieved 2026-11-14* (the Egyptian Holding Company for Biological
  Products and Vaccines, a government body). The image is not committed; its URL is still to be supplied (§5.8 Q1).
- **Compulsory (as transcribed):** day 1 Hepatitis B (once); month 1 BCG (once); 2, 4 and 6 months OPV 1–3 and Hexavalent
  1–3 (DPT, Hib, Hepatitis B, IPV); 9 months OPV 4; 12 months MMR 1 and OPV booster 1; 18 months DPT booster, MMR 2 and
  OPV booster 2. "Month N" is N calendar months after birth; "day 1" is the date of birth.
- **Recommended optional:** PCV at 2, 4, 6 months and a booster at 12–15 months; Rotavirus at 2 and 4 months;
  Meningococcal at 9 and 12 months; Chickenpox and Hepatitis A at 12 months, second doses at 18–24 months; Hib booster at
  18–24 months; HPV at 9 years. These are the page's optional vaccines (replacing the earlier ad-hoc list), plus a
  free-text "other". An optional row is marked "optional", has its own given date and optional next-dose date and the
  same reminder, and **never counts as overdue**.

**5.3 Storage.** `vaccination_entries`, append-only (D5 trigger): patient, dose key (a schedule code, or a generated key
for an optional row), the schedule version it was saved under, kind (compulsory or optional), vaccine name as shown,
due date, given, given on, given at, next dose on, the saving user and time. A row's current state is its latest entry;
the trail is all of them. Clinic-level (no branch: a child's record is the clinic's, not a visit's). Rejected: a mutable
row plus a revisions table, two tables where one append-only table already answers both questions.

**5.4 Overdue.** A compulsory dose is overdue when its latest entry is not "given" and its due date (the entry's, else the
computed one) is before today in the clinic's zone. Optional rows never are. The paediatric section shows the count
beside its button; the page marks each overdue row.

**5.5 Reminders.** Saving a row with a next-dose date creates a `VACCINE_DUE` intent in `outbound_message_intents`,
scheduled 7 days before that date and keyed per patient, dose and date, so a re-save does not send twice and a changed
date replaces the old intent. It goes only under the patient's existing WhatsApp opt-in. The intent carries the patient
rather than an appointment (the table's `appointment_id` becomes nullable, with a CHECK that each kind carries what it
needs). It is sent with a template the founder has approved on Meta; **until that template's name is configured
(`WHATSAPP_VACCINE_DUE_TEMPLATE`), the intent is created and waits**, neither sent nor failed, and the operator console
shows how many are waiting per clinic, with no patient named (F6). A dose recorded as given before the reminder goes out
skips it.

**5.6 Access.** Read under `patients.read` (every staff role, reception included); written under `visits.write` (doctors).
Both are patient-scoped routes, `/patients/:id/vaccinations`, tenant-checked like every patient read.
**Amended 2026-11-18 (§11.0):** clinical content, read under `visits.readContent` and written under `visits.write`, by a
doctor (or an admin or owner through their own doctor record) assigned PAEDIATRICS, family doctors included when the admin
assigns it, for any patient. **Reception sees no clinical record at all, this one included:** the read-only exception of
2026-11-15 is withdrawn (ruled 2026-11-18), the button leaves reception's patient page, and the API refuses reception like
every other record. Q2's "any doctor" now means any doctor assigned PAEDIATRICS.

**5.7 PAEDIATRICS v3** drops the growth chart field; the adoption offer names the removal ("growth charts are deferred").

**5.8 Open questions.**
- Q1. The poster's URL, to complete the citation in the file's header.
- Q2. Any doctor in the clinic may write a child's record, present or not (the record page is reached from the doctor's
  patient list, outside a visit). Recommended: yes, since the record is the child's, not a visit's; every save is trailed.
  **Ruled 2026-11-15: yes, any doctor, not only paediatricians — family doctors give vaccines.**
- Q3. One template name for every clinic (`WHATSAPP_VACCINE_DUE_TEMPLATE`), or one per clinic's WhatsApp account?
  Recommended: one setting now, per clinic when a second account exists.
- Q4. A child older than the schedule (say 8 years, never recorded) shows every compulsory dose overdue. Recommended: show
  them, since that is the truth on file; the doctor marks them given "elsewhere" with the date if known.
- Q5 (from the #288 review). A wrong entry is corrected by a new entry, but `vaccination_entries` has **no reason column**:
  the trail shows who changed what and when, not why. Adding one is a schema change (a nullable `reason`, required by the
  route when a dose already saved is saved again). **Ruled 2026-11-15: built** — nullable `reason`, required by the route on
  any re-save of a dose (`CORRECTION_REASON_REQUIRED`), shown in the row's expanded trail.
- Q6. The English abbreviations in `egypt-schedule.ts` (HepB, Hexa, Rota, Men, VAR, HepA, …) are ours, not the poster's.
  **Accepted 2026-11-15.**

**5.9 Estimate.** ≈ 4 days: schema and the intent change 0.5; schedule file, routes and reminders 1.5; the page, buttons
and overdue indicator 1.5; PAEDIATRICS v3, seed and preview 0.5.

**V, as built (2026-11-14).** `apps/api/src/modules/vaccinations/` holds the schedule file (`egypt-schedule.ts`: a TypeScript data module, since JSON
cannot be imported by both the CommonJS build and the seed's native ESM), the pure
rules (`schedule.ts`), the record routes and the reminder helper; `vaccination_entries` is append-only and clinic-level. The
console's clinic list counts each clinic's waiting vaccine reminders (due or held, never a patient). `whatsapp-templates.ts`
proposes the template `vaccine_due_reminder_v1` for the submission script; it is sent only under the name the founder sets
in `WHATSAPP_VACCINE_DUE_TEMPLATE` once approved. Writes are open to any doctor in the clinic (Q2, ruled).
After the founder's review (2026-11-14): one compact row per dose tinted by state, one expanded at a time; a tick writes
nothing until Save and a saved dose cannot be unticked; optional vaccines are their own group; and the Arabic vaccination
report (`VaccinationSheet.tsx`, the D45 exception, on the plan sheet's letterhead) prints from the drawer and the record.

### 5.10 Deferred: the paediatric growth charts (ruled 2026-11-14)

Dropped from this release and from the WHO request. The design below is kept as it was; G1's work (engine, points
endpoint, screens and a WHO-table conversion script) sits on the local branch `feature/charts-g1`, unpushed.

#### Former §5: paediatric growth charts

**5.1 Reference data.** WHO Child Growth Standards (2006), 0–60 months, by sex: weight-for-age, length/height-for-age,
head circumference-for-age, as LMS tables. Above 60 months, the WHO 2007 Reference has height-for-age to 19 years and
weight-for-age only to 10. It has **no head circumference**. Recommended for v1: the 2006 standards, 0–60 months, all
three; the 2007 reference for height (61–228 months) and weight (61–120); beyond those ranges, points without lines,
and the chart says why.

**5.2 Swappable reference files (ruled 2026-11-12).** The engine knows no reference of its own. It reads one file per
measure and sex (`apps/web/src/features/visits/growth/references/*.json`). Each file opens with a header object naming
its **source, version and licence**, followed by its LMS rows. A reference is replaced by swapping files, never by
changing code. A test re-derives one published percentile per table from the LMS rows, so a mangled file fails.
- **No table, no plot.** With no file for a measure and sex, the module refuses and says so (§5.5). It never falls back
  to another reference, and never to a plain trend without saying why. Recommended (Q13): a file whose header lacks
  any of the three counts as no table.
- **The WHO tables ship only once WHO's written permission is on file** (Q8, ruled). Until then the repository holds
  the engine and a test-only fixture table, and no WHO data. Recommended (Q14): the permission is kept at
  `docs/licences/who-growth.md`, and each WHO file's licence field names it.
- **Where the tables are, and why permission is still needed (checked 2026-11-13).** data.who.int licenses its datasets
  CC BY 4.0 ("Unless specifically indicated otherwise, these Datasets are provided to you under a Creative Commons
  Attribution 4.0 International License", https://data.who.int/redirect-pages/footer/learn-more/terms-and-conditions),
  but it publishes **no growth dataset**: neither the 2006 standards nor the 2007 reference is there. Both live only
  under who.int/tools (e.g. https://www.who.int/tools/child-growth-standards/standards/weight-for-age,
  https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/bmi-for-age), files on cdn.who.int, pages
  stating no licence of their own. WHO's website terms (https://www.who.int/about/policies/terms-of-use) allow extracts
  "for research or private study", "not for sale or for use in conjunction with commercial purposes", and require
  "explicit, prior authorization in writing" for substantial reproduction; https://www.who.int/about/policies/publishing/copyright
  says "Permission is required for commercial uses and licensing of WHO materials." So G2 waits on a request through
  WHO's form (https://www.who.int/about/policies/publishing/permissions), which the founder is submitting; the reply
  is what `docs/licences/who-growth.md` will hold.

**5.2a The measurements come from vitals (Q15, ruled 2026-11-12).** Weight, length/height and head circumference are
read from `visits.vitals` (`weightKg`, `heightCm`, `headCircumferenceCm`), the single source. A visit with no vitals value
for a measure has **no point** on that chart, and never a fallback to a section value (a v1 section may still hold one).

**5.3 Age and sex.**
- Age in **days**, from `date_of_birth` to the visit's date in the clinic's zone (completed visit: `completed_at`; draft:
  the date the visit screen is showing), passed in, never read inside the computation. It is plotted in months (days ÷ 30.4375),
  as WHO does.
- Sex from `patients.gender`, `MALE`/`FEMALE` only. **Never defaulted.**
- **Length vs height:** WHO measures recumbent length under 24 months and standing height after. The field is one
  number labelled "Length/height". Recommended: plot as recorded, with the axis label switching at 24 months, and no 0.7 cm
  adjustment in v1 (§7 Q9; the pilot paediatrician decides).

**5.4 Percentile lines:** 3, 15, 50, 85, 97, WHO's own set. Rejected: 3/10/25/50/75/90/97, which is the CDC convention
and not what WHO's charts print.

**5.5 When something is missing** (a sentence that names only what is actually missing):
| Missing | Shown |
|---|---|
| Reference table for the measure and sex | No chart. "No growth reference is installed for this measurement." The trend view (§6) still shows the numbers. |
| Birth date | No chart. "The growth chart needs the patient's date of birth." |
| Sex | The points as a plain trend (§6), no percentile lines. "Percentiles need the patient's sex." |
| A vitals value on a visit | That visit has no point on that chart, never a fallback to a section value; the others still draw. |
| Fewer than one point | Nothing drawn, no sentence. |

**5.6 Where:** in the paediatric section on the visit screen (current visit highlighted), the past-visit view, and the
doctor's patient record. Which visits: the patient's completed visits whose vitals hold the value, under the same read
rule as the record already applies. **Print:** not in v1 (§7 Q10). The report prints what was written at
this visit, and a growth chart is a view across visits.

## 6. Trend chart

- **Fields:** every `number` field in a section's snapshot, default or own, for every specialty. A series is matched by
  `(code, key, unit)`. A change of unit starts a new series rather than plotting kg against lb. Two doctors' own fields
  with the same label have different keys, so they are separate series. Rejected: matching own fields by label, which
  would join two doctors' differently-defined numbers.
- **Visit vitals join as series of their own** (Q11, reversed 2026-11-12): `systolic`, `diastolic`, `pulseBpm`,
  `temperatureC` and `weightKg` from `visits.vitals` (keys and fixed units in `apps/web/src/domain/vitals.ts`). `heightCm`
  and `headCircumferenceCm` are also vitals but were not named, so they are not included. A vitals series is never merged with a section field of the same name.
- **Visits:** the last 12 points by default, "all" on request. Two points minimum to draw a line; one point shows as a value.
- **Where:** the past-visit view and the doctor's patient record (Correction 1). Never the reception card.
- **Print:** none. Same reason as §5.6.

## 7. Questions and rulings (all ruled 2026-11-12)

| # | Question | Ruling |
|---|---|---|
| Q1 | Charts as hand-written SVG, or a charting dependency? | **SVG, no dependency.** |
| Q2 | `chart` defaults-only, never an own field type? | **Yes** (§3). |
| Q3 | Build the v2 adoption offer now, before rollout (reverses the timing in TEMPLATES §10.6)? | **Yes, narrowly as §3.** |
| Q4 | One table pair for the dental plan (Correction 3)? | **Yes.** |
| Q5 | The dental condition list (§4.3) read by a dentist? | **Yes; the founder is arranging it.** "Retained root" added now; building does not wait; the reading arrives as `componentVersion` 2. |
| Q6 | Marking a plan item done adds a `visit_procedures` row? | **Yes, carrying the item's snapshot price, never the service's current price, proven by breaking.** |
| Q7 | Treatment-plan sheet: frame follows print language, charting English? | **Yes** (§4.7). |
| Q8 | WHO data licence. | **Swappable files with source, version and licence in each header; WHO's tables only with WHO's written permission on file; no table, no plot** (§5.2). |
| Q9 | Length vs height: plot as recorded, no 0.7 cm adjustment in v1? | **Yes.** |
| Q10 | Print growth charts in v1? | **No print in v1.** |
| Q11 | Visit vitals in trends? | **Reversed: yes.** BP systolic and diastolic, pulse, temperature and weight from `visits.vitals`, as series of their own (§6). |
| Q12 | Dental as two PRs (D1, D2), one preview each? | **Yes.** |
| Q13 | A reference file missing source, version or licence: no table? | **Yes.** |
| Q14 | WHO's written permission kept at `docs/licences/who-growth.md`? | **Yes.** |
| Q15 | Which source does the growth chart read? | **`visits.vitals`, the single source.** PAEDIATRICS v2 removes the three duplicated section fields; no vitals value, no point, never a fallback; the adoption offer names the removal (§3, §5.2a). |

## 8. PR split, estimates, and the break each must survive

Estimates are working days for Claude, excluding the founder's review time.

| PR | Delivers | Days | Break that must fail |
|---|---|---|---|
| D0 | `chart` type (defaults only), component validators, `DENTISTRY` v2 (adds the chart) and `PAEDIATRICS` v2 (adds the chart, removes the three vitals-duplicated fields), the adoption offer naming additions and removals | 2 | an own field of type `chart` is refused; adopting v2 keeps the doctor's hides and own fields and drops the removed ones; a copy cannot move back to v1 |
| D1 | odontogram recording, pre-fill, F4 correction, report print (SVG plus list) | 3 | a correction to visit 2 leaves visit 5's chart unchanged; an unknown condition or FDI number is refused |
| D2 | `dental_plan_items` + events, done → `visit_procedures`, treatment-plan sheet | 3.5 | UPDATE/DELETE on events raises; reception reading the plan is refused at the route; a later price change leaves the quote **and the procedure row created on "done"** unchanged |
| ~~G1~~ | **Deferred (2026-11-14).** Growth engine, reference files, refusal, missing-data rules | — | — |
| ~~G2~~ | **Deferred (2026-11-14), and dropped from the WHO request.** The WHO files and their licence | — | — |
| V | the paediatric vaccination record (§5): schedule file, append-only entries, overdue, `VACCINE_DUE` reminders, PAEDIATRICS v3 | 4 | an entry cannot be updated or deleted; reception writing is refused at the route; an optional row is never overdue; a reminder waits, unsent, while no template is configured; a new schedule version makes its new dose due for a child already recorded |
| T | trend view on the past visit and the doctor's record, section number fields and the five named vitals | 2.5 | a unit change splits the series; vitals weight and a section weight stay two series; the reception card shows nothing |

**Total ≈ 15 days.** Dental ≈ 8.5, vaccinations ≈ 4 (growth deferred, 2026-11-14), trends ≈ 2.5. Every PR carries a screen, so each waits for a preview, with auto-merge off.

**D0, as built (2026-11-12).** `chart-components.ts` holds the two components (odontogram v1 with Retained root; growth,
which takes no value). Own fields are refused `chart` at the DTO, in the edit and by the trigger, which also refuses a copy
moving back a version. `POST /section-templates/:id/adopt` rebuilds a copy on the latest version (`adoptCopy`). Until D1 and
G1 draw them, a chart field shows no input, prints nothing, and every save sends its stored value back unchanged.
**Ruled at the D0 preview (2026-11-12):** each template version stores a note per removed field (`removal_notes`, English
and Arabic), and the offer shows it; DENTISTRY v2 drops the typed "Teeth involved (FDI)", which the chart replaces, while
earlier visits keep it in their snapshot; a seeded dentist with completed visits joins the seed in D1. The note reads "now
read from the visit's vitals": the ruled "at check-in" was not used, because vitals are entered on the visit screen only.

**D1, as built (2026-11-13).** Opening a DENTISTRY section copies the patient's latest completed chart
(`visit-section-prefill.ts`): completed visits only, under the Level 2 rule the draft was claimed with. The chart (`features/
visits/odontogram/`) records on the visit and in the correction screen, and the past visit and the report print it with one
findings line per tooth. The seed's Nile clinic gains a dentist and a child in mixed dentition with two completed dental
visits and one waiting today. After the founder's two reviews of #286 the chart is drawn as a jaw: each arch a U open at
the back (an arc through the canines, then near-vertical legs), hand-drawn occlusal crowns by type in mm, nearly touching
and filling 80% of the width; primaries at 70% on an inner U beside their successors. Renders: `docs/charts/odontogram-*.png`.

**D2, as built (2026-11-14).** `dental_plan_items` and append-only `dental_plan_item_events` (`dental-plan.ts`, its own
controller under `visits.readContent`/`visits.write`). A trigger enforces the item's rules: inserted PLANNED only, never
deleted, its tooth/service/currency fixed, PLANNED → DONE | CANCELLED and a mistaken DONE back to PLANNED, the price moving
only while planned, and a DONE item's procedure line on its visit at exactly its snapshot price, so Q6 holds in the database
too. A plan item's tooth must be in the dentition of the visit's chart. To make that dentition a fact, a chart with no teeth
is now stored when its dentition is Primary or Mixed (D1 dropped every toothless chart, so a switch to Mixed was lost). A
plan line in the procedures says "from the treatment plan" and is undone only through the plan. The plan sheet
(`TreatmentPlanSheet.tsx`) is Arabic, as ruled in §4.7, and has its own frame so the four clinical sheets keep theirs.
**Layout, ruled 2026-11-14:** printed, the chart is a record at a third of the width beside its findings list, never a
page of its own (the plan sheet has none); on the visit screen it is at most 480 px, the tooth panel opens beside it from
the `lg` breakpoint and below it under that, and a collapse control folds it to a one-line summary, held only on screen.
**Ruled at the D2 preview (2026-11-14), replacing the near-vertical molars of #286's second review:** the arches are
compact, the whole drawing landscape at about 4:3; at the next review each arch became a horseshoe, a half-ellipse 0.7 as
deep as it is wide, the incisors on a rounded front and the molars running back parallel, never a point at the midline
(a 42° arc with straight legs had made a diamond). The chart is capped at 480 px
recording and 360 px read-only; a two-line report prints on one page with the chart at most 60 mm high, proven by a
Playwright PDF of the seeded report (`e2e/report-one-page.spec.ts`, run by CI's smoke job). Seeded visits take their
complaint, diagnosis, plan and notes from their doctor's specialty (`prisma/seed/clinical-phrases.ts`). The plan panel is
workflow, not charting: its labels follow the interface language (strings.ts) and services show `name_ar` in Arabic and
`name_en` in English, tooth codes staying English; the chart above it is unchanged. Both procedure pickers (the plan's and
the visit's) offer only services of type PROCEDURE, and the demo clinic seeds seven dental procedures.
**Ruled at #287's approval (2026-11-14):** both pickers stay filtered to PROCEDURE, because a consultation is the
appointment's own service, charged from the booking, and a line for it would charge twice. Vaccination appearing in a
dentist's list is accepted; a specialty tag on services, to narrow the list per doctor, is a later release.

**T, as built (2026-11-15).** `GET /appointments/:id/trends` (`visits.readContent`, its own controller) reads through the
past visit's gate exactly (`resolveAccess`, then full history or the patient in the caller's care now), writes the
cross-doctor `READ_SENSITIVE` row the same way, and plots **completed visits only**: a draft's numbers are not yet a fact.
`trend-series.ts` is pure: a section series per `(code, key, unit)` from the snapshot's own visible `number` fields, a vitals
series per key (`vitals:*`, fixed units) for the five named vitals, never merged; points oldest first. The panel
(`TrendsPanel.tsx`, `TrendChart.tsx`) is hand-written SVG, one small multiple per series: a 2px line, ringed points, the
latest value at the end, a crosshair snapping to the nearest visit on hover or focus, a values table on request, the last 12
visits with "all" on request, one point shown as a value, the current visit marked on the past visit. It sits on the past
visit and below the visit list of the doctor's record (read through the newest visit's appointment). Reception: the route
refuses it (`visit-trends.integration.spec.ts`), and `web-trends-placement.spec.ts` holds the panel to those two views. The
seed now writes plausible vitals on completed visits from its own fixed-seed PRNG (`seed-vitals.ts`), so no other seeded
value moves. Breaks: a series id without its unit (two tests failed); vitals weight keyed as a section weight (the named
test failed); the reception card importing the panel, and the route opened to `appointments.read` (each failed its test).

## 10. Rulings of 2026-11-12, and the question they opened

**Ruled:** Q1–Q14 as recorded in §7, in the founder's words: Q1, Q2, Q4, Q7, Q9, Q12, Q13, Q14 yes; Q3 yes, narrowly as
§3; Q5 yes, with "Retained root" added and the dentist's reading arriving as `componentVersion` 2, building not waiting
for it; Q6 yes, the procedure row carrying the plan item's snapshot price, proven by breaking; Q10 no print in v1; Q11
reversed, the five vitals joining trends. Q8 was ruled earlier the same day (§1). Every PR carries a screen: each is
previewed, with auto-merge off.

**Q15: which source does the growth chart read?** Found while recording Q11: `visits.vitals` already held `weightKg`,
`heightCm` and `headCircumferenceCm`, the last offered under age 5 (`apps/web/src/domain/vitals.ts`). These are the
same three measures as the paediatric section's `weight`, `height` and `head_circumference`, so one visit could hold a
child's weight twice, in two places that could disagree.

**Ruled 2026-11-12:** `visits.vitals` is the single source for weight, height and head circumference. PAEDIATRICS v2
removes the three duplicated number fields from the section; nothing in production holds them, because F is not
deployed yet. The growth chart reads vitals. A visit with no vitals value has no point, never a fallback. The
adoption offer for v2 names the removal. This replaces §1's "from the section's existing numeric fields", and it
unblocks D0 as designed. The recommendation it overrode (keep the section fields and read them) is not carried forward.

### 10.1 Post-rollout list (started 2026-11-18)

Work the founder has named for after the rollout. Not scheduled; each needs its own design before building.

- **A printed sheet or record that implies a billable service adds it to the visit's charges automatically, priced from
  the price list.** Today the doctor adds the procedure from the picker, which prices it (CHARTS-DESIGN D2, Q6).
- **A contracted map tile source for the attendance point's map** (ruled on the #319 preview, 2026-11-24). This release
  uses OpenStreetMap's public tiles, under their fair-use policy (`ATTENDANCE-DESIGN` v2 §12); `PointMap.tsx` names the
  tile URL in one constant.

## 11–14. Four specialty records (brief of 2026-11-17)

§15 ruled 2026-11-17. Four PRs in the order below, one preview each, auto-merge off, each after the previous merges.

### 11.0 What every record shares (the vaccination pattern, §5, with two ruled differences)

- **One gate on records, ruled 2026-11-18 at the #299 review, replacing the earlier «سجلات أخرى» rule: the specialties the
  admin assigned to the doctor, nothing else.** OBGYN → pregnancy, PAEDIATRICS → vaccinations, OPHTHALMOLOGY → eyes,
  NUTRITION → nutrition, ENT → hearing. A doctor sees a button in the patient header (visit screen and the doctor's record)
  for every record whose specialty is assigned to them, **for any patient**; two specialties, two buttons; no «other
  records» menu. The API refuses reading or writing a record outside the caller's assigned specialties
  (`RECORD_NOT_YOUR_SPECIALTY`, 403); an admin or owner counts only through their own doctor record.
- **There is no patient rule.** No age or sex check, no hiding or refusing by patient: whether a record fits the patient
  is the doctor's judgement, and a patient who outgrows a record simply stops seeing that doctor. (A same-day draft that
  added such checks was struck; `records/record-rules.ts` holds the one gate on each side.)
- **The vaccination record follows the same gate** (§5.6 amended): whichever doctors the admin assigned PAEDIATRICS,
  family doctors included when assigned. Reception sees no clinical record, vaccinations included (ruled 2026-11-18).
- **The page.** Compact rows, newest first, one expanded at a time on tap, an explicit Save, nothing written before it.
- **Storage.** One append-only table per record (D5 trigger), like `vaccination_entries`: a row's current state is its
  latest entry, the trail is all of them. **A re-save requires a reason** (`CORRECTION_REASON_REQUIRED`), shown in the
  expanded trail; the audit trigger records each entry. Clinic-level, never hard-deleted.
  Rejected: one generic table with a jsonb value per kind. Validation would live only in code, and T and the prints
  would each re-parse it.
- **Access, ruled.** Clinical content: read under `visits.readContent`, written under `visits.write`. That is doctors,
  and an admin or owner with an active doctor record (G3); **reception and a non-practising owner or admin have no
  access, not read-only** (unlike V). Any doctor of the clinic may write (V's Q2). Patient-scoped routes, tenant-checked;
  a cross-tenant id is 404.
- **Rows belong to a visit (§15 Q2).** A per-visit row is bound to the visit it was entered from, because its weight,
  blood pressure and height *are* that visit's vitals (Q15) and because T plots per completed visit. The page opened
  from a visit adds rows to that visit; opened from the doctor's record it shows the history and takes corrections only.
- **Vitals are never duplicated (Q15).** Weight, height and blood pressure are read from `visits.vitals` and shown in
  the row; the row's inputs for them write the visit's vitals while it is a draft. No record table has a weight,
  height or blood-pressure column. Today a completed visit's vitals **cannot be corrected at all** (the correction path
  carries the six text fields and section values only), so R1 adds vitals to it, with reason and revision (Q3).
- **Print, ruled.** An Arabic sheet printed alone through the sheet-only print path (`print-sheet`, `data-sheet`, as
  `VaccinationSheet.tsx`), on the clinic letterhead; the D45 exception, since it goes home with the patient. Numbers and
  clinical abbreviations stay Latin and LTR inside it. **An empty record prints nothing** and its print button is
  disabled. Each sheet fits **one A4 page**, proven by a Playwright PDF of the seeded sheet (as `report-one-page.spec.ts`).
- **Specialty sections lose what the record now holds (§15 Q4).** Like PAEDIATRICS v2, a new template version removes
  the duplicated fields with a removal note («تُسجَّل الآن في سجل الحمل»…), offered through the adoption offer; earlier
  visits keep their snapshot.
- **T.** A record's numeric series joins T as a series of its own, `record:<kind>:<key>` with a fixed unit, per
  completed visit, never merged with a section field of the same name (§6's rule).

### 11. Obstetrics: the pregnancy record

**11.1 The episode.** One open pregnancy per patient at a time (`PREGNANCY_ALREADY_OPEN` otherwise); opened only for a
patient whose sex is `FEMALE` (a patient with no recorded sex is refused, saying so). Episode facts: LMP; EDD; gravida,
para and abortions (§15 Q5); the dating method. Each change is an episode entry, with a reason on change.
- **EDD from LMP by Naegele's rule: LMP + 280 days.** Source: ACOG Committee Opinion No. 700, *Methods for Estimating
  the Due Date* (ACOG, AIUM, SMFM), Obstet Gynecol 2017;129(5):e150–e154: "By convention, the EDD is 280 days after the
  first day of the LMP."
- **Ultrasound override, recorded.** The doctor may set the EDD from an ultrasound (date of scan, the scan's gestational
  age); the entry records method `ULTRASOUND`, the LMP-based EDD it replaced, and the reason. The page shows the
  difference in days and, as advice only, ACOG CO 700's redating thresholds for the scan's gestational age (more than
  5 days before 9w0d; 7 days to 15w6d; 10 days to 21w6d; 14 days to 27w6d; 21 days from 28w0d, where CO 700 also
  warns that a small fetus may be growth-restricted rather than misdated). Never applied automatically (Q6, ruled).
- **Gestational age at a date** = completed weeks and days from (EDD − 280 days) to that date, in the clinic's zone,
  the reference date passed in. With an LMP-dated EDD this equals date − LMP.
- **Closing records the outcome** (§15 Q7): outcome, date, and for a birth the mode of delivery; a closed episode
  takes no new visit rows and is read-only except by a corrected entry with a reason.

**11.2 One row per antenatal visit:** gestational week (computed, never typed); weight and blood pressure (the visit's
vitals); fundal height (cm, 10–45); fetal heart rate (bpm, 60–220, or "not heard"); fetal movement (present / reduced /
absent / not assessed); urine protein and urine glucose (dipstick: negative, trace, 1+, 2+, 3+, 4+); oedema (none, 1+,
2+, 3+); notes (500 characters).

**11.3 T.** Weight and blood pressure are already T series (vitals, §6); fundal height and fetal heart rate join as
`record:obstetric:*` (§15 Q8).

**11.4 The printed antenatal card (ruled: printed).** Arabic frame: the clinic letterhead, the patient, the episode
(LMP, EDD and its method, G/P/A), then a table, one line per visit: date, gestational week, weight, BP, fundal height,
FHR, movement, urine protein/glucose, oedema. At most **16 visit lines** on the one page, the latest 16, with a line
saying how many earlier visits are on the record (§15 Q9). A closed episode prints its outcome.

**11.5 Sizes.** Screen: rows at most 720 px wide; the expanded row is a two-column form from `lg`, one column below.
Print: table at 9 pt, the card one A4 page.

**11.6 Seed.** The Nile clinic's OBGYN doctor has a patient in her second pregnancy (G2 P1), dated by ultrasound at
11 weeks with the override recorded, six antenatal rows over the last five months with vitals, and a visit waiting today.

### 12. Ophthalmology: the eye record

**12.1 One row per visit:**
- **Visual acuity per eye, uncorrected and corrected, pinhole optional**, on the 6/x Snellen scale: 6/60, 6/36, 6/24,
  6/18, 6/12, 6/9, 6/7.5, 6/6, 6/5, 6/4, and below 6/60: 5/60, 4/60, 3/60, 2/60, 1/60, CF, HM, PL, NPL (Q10, ruled).
  Notation: the Snellen fraction at 6 metres, test distance over the distance at which the line subtends 5′, as in the
  ICO *Visual Acuity Measurement Standard* (Colenbrander, Ital J Ophthalmol 1988;2(1):1–15). No standard fixes this line
  set; it is the conventional chart progression, for the pilot ophthalmologist to read (Q17). A choice, never free text.
- **Intraocular pressure per eye**, mmHg, 0–80, feeding T (`record:eye:iopRight`, `iopLeft`).
- **Spectacle prescription per eye:** sphere and cylinder in 0.25 D steps (−30 to +30, −10 to +10), axis 1–180°
  required exactly when the cylinder is not zero, and near add (+0.25 to +4.00, 0.25 steps, optional; negative or zero
  refused). Terms as ISO 13666:2019, *Ophthalmic optics — Spectacle lenses — Vocabulary*. The steps and ranges are ours,
  not the standard's. The cylinder sign is recorded as written, never transposed.
- **PD, corrected at the founder's review of #299 (2026-11-18): one binocular distance for both eyes**, 40–80 mm in
  0.5 mm steps, with an optional near PD in the same range. Reason: in Egypt a prescription writes the binocular PD
  (62–66 mm typical), so the first draft's per-eye 20–40 mm refused every real prescription. Stored in the existing
  columns `pd_mm` (the distance PD) and `near_pd_mm` (the near PD), renamed from the first draft's `right_pd` / `left_pd`.
  An invalid save reports every invalid field at once, each under its own input with its range.
- **Every refusal names its range** (`FIELD_OUT_OF_RANGE`, e.g. «المسافة بين الحدقتين: من 40 إلى 80 مم»), never only
  "the value was not accepted"; `eye-range-messages.spec.ts` holds each message to the bounds in `eye-exam.ts`.

**12.2 The printed spectacle prescription.** An Arabic sheet: letterhead, patient, date, the conventional grid
(rows OD/OS, columns SPH, CYL, AXIS, ADD) in Latin and LTR, PD printed once below it as opticians expect ("PD 64 mm ·
Near PD 61 mm"), the doctor's name and a signature line. Visual acuity and IOP are not printed on it (it goes to the
optician). One page; a row with no prescription prints no sheet.

**12.3 Sizes.** Screen: the per-eye fields as two columns (OD, OS), at most 640 px. Print: the grid at most 120 mm wide.

**12.4 Seed.** The Nile clinic's ophthalmologist has a myopic patient with three yearly rows (sphere drifting −2.00 to
−2.75, IOP 14–17) and a visit waiting today.

### 13. Nutrition: the nutrition record

**13.1 One row per visit:** weight and height (the visit's vitals, Q15); waist circumference (cm, 40–250); body fat %
(optional, 3–75); BMI **computed, never typed**; a target weight (kg).
- **BMI = weight (kg) / height (m)²**, from that visit's vitals, one decimal. Categories for adults: under 18.5
  underweight; 18.5–24.9 normal; 25.0–29.9 overweight; 30.0–34.9 obesity class I; 35.0–39.9 class II; 40.0 and over
  class III. The four main cut-offs are WHO's own (WHO Nutrition Landscape Information System, citing TRS 854, *Physical
  status: the use and interpretation of anthropometry*, 1995); the three obesity classes are TRS 894, *Obesity: preventing
  and managing the global epidemic* (2000), Table 2.1, which names 25.0–29.9 "pre-obese". The screen says "overweight",
  WHO's current term.
- **Under 18, no category** (§15 Q11): children need WHO's BMI-for-age reference, which is under the licensing
  question of §5.2. The row shows the number and says the category needs an adult.
- No height on the visit, no BMI, never a fallback to an earlier visit's height.

**13.2 T.** Weight (vitals), height (vitals `heightCm`, newly named for this record), BMI, waist and body fat as series;
target weight as a dashed reference line on the weight series, not a series of its own (§15 Q12).

**13.3 The printed diet plan.** An Arabic sheet: letterhead, patient, date, current weight, BMI and its category, target
weight, then the meals the doctor filled: breakfast, morning snack, lunch, afternoon snack, dinner, and free lines for
fluids and foods to avoid (each at most 400 characters, so the page holds). The plan is saved with the row; a new row
opens with the previous plan's meals filled in, to edit (§15 Q13).

**13.4 Sizes.** Screen: the meals as six stacked text areas, at most 720 px. Print: one A4 page.

**13.5 Seed.** A nutrition doctor (§15 Q1) has an adult patient with four monthly rows, weight falling 96 → 89 kg toward
a target of 80, and a diet plan.

**13.6 Extensions (founder, 2026-11-18), replacing 13.3's free-text meals.**
- **Foods.** Ruled: one shared, read-only list of 184 foods for every clinic (`foods`). It comes from the founder's
  `healthy-foods-eg.csv`, committed at `prisma/data/`. Values are per 100 g, with an Egyptian household portion in grams. Codes,
  categories and notes are kept, the file's source line is recorded, and the "home-style estimate" rows are flagged. A
  migration loads it. A unit test parses the file strictly (a malformed row is refused, naming its line) and fails if the
  migration drifts from the file. Each clinic's nutrition doctor adds their own foods (`clinic_foods`), seen only in that
  clinic. *Rejected:* a full copy per clinic, where a correction to the file would reach no existing clinic.
- **The plan is built from foods.** Five meals (breakfast, morning snack, lunch, afternoon snack, dinner) each hold food
  lines with a quantity in portions or grams, plus free text for fluids and for foods to avoid (each at most 400
  characters). **At most eight foods per meal**, the largest plan proven to print on one page
  (`e2e/diet-sheet-one-page.spec.ts`: 5 × 8 lines and both texts at 400 characters; at 20 a meal it ran to two pages). Each line snapshots the food's per-100 g values, so a later correction to the list never changes a plan
  already given.
  - **Totals:** kcal, protein, carbs, fat and fibre, per meal and per day, with `grams = portions × portion_g` and
    `value = grams / 100 × per_100g`. kcal is a whole number, the rest one decimal. They are computed by one pure
    function that the API and the web share.
- **Templates are a library, not a clinical record** (founder's review, 2026-11-19). A plan can be saved as a template owned
  by the clinic, with its author's name. Any nutrition doctor of the clinic can use it. Its author and an admin edit it in
  place; any other doctor's edit saves a new template owned by that doctor (name prefilled «نسخة من {name}», editable),
  and the original is never written over, even by a direct PATCH. No correction reason is asked: the reason rule is the
  patient's plan entries' alone. «خاص بي» hides a template from the other doctors, and the API enforces that. A new plan
  starts empty, from a template, or from the patient's previous plan.
- **The Arabic diet sheet** shows the meals with portions and the day's totals, prints alone on one page, and has
  «إرسال واتساب» (kind `DIET_PLAN`, §17).
- **«الدايت»** sits beside the prescription in the visit, for a doctor assigned NUTRITION, and opens the record with its
  plan. The header button (§11.0) opens the same record. NUTRITION becomes a specialty code.

### 14. ENT: the hearing record (audiogram)

**14.1 One audiogram per visit:** per ear, air- and bone-conduction thresholds at **250, 500, 1000, 2000, 4000 and
8000 Hz**, in dB HL, −10 to 120 in 5 dB steps; any cell may be blank (not tested) or "no response" at the stated level.
Bone conduction is not tested at 8000 Hz by convention; its cells are offered but optional.

**14.2 The chart.** A fixed SVG drawn from the numbers, never drawn by hand: frequency on a log axis left to right, dB HL
increasing downward, one octave as wide as 20 dB is tall (the ASHA convention). Symbols from ASHA, *Guidelines for
Audiometric Symbols* [Guidelines], 1990, doi:10.1044/policy.GL1990-00006): "One octave on the frequency scale shall be
equivalent in span to 20 dB on the HL scale." Right air O, left air X, right bone <, left bone >; masked air right △,
left □; masked bone right [, left ] (the right ear's on the left of the frequency line, the left ear's on the right).
**No response:** an arrow on the lower part of the symbol, about 45° down and to the left for the right ear, down and to
the right for the left ear. ASHA: "Color coding is not necessary"; right red and left blue are kept as convention, the
symbols carrying the ear. Masked symbols need a "masked" tick per cell (Q14, ruled). The chart is English and LTR (§1).

**14.3 PTA per ear** (Q15, ruled): the mean of the air-conduction thresholds at 500, 1000, 2000 and 4000 Hz, the
four-frequency average of WHO, *World report on hearing* (2021, ISBN 978-92-4-002048-1). WHO defines it on the better ear
to grade hearing loss for epidemiological use; the record computes it for each ear, shows no grade, and names it
"PTA (WHO, 4 frequencies)" on screen and print. With any of the four blank or "no response", no PTA and a sentence
saying which frequency is missing. Feeds T (`record:hearing:ptaRight`, `ptaLeft`).

**14.4 Print.** The audiogram prints **beside the ENT section's findings** on the visit report, at a fixed size like the
odontogram: at most 60 mm high and 47 mm wide (the octave/20 dB aspect), with the PTA per ear under it. The record's own
Arabic sheet prints the audiogram at 90 mm high with the threshold table and PTA (§15 Q16).

**14.5 Sizes.** Screen: the chart at most 480 px wide when recording, 360 px read-only, the threshold grid beside it
from `lg`, below it under that.

**14.6 Seed.** The Nile clinic gains an ENT doctor with a patient showing a sloping high-frequency loss on the left
(two audiograms a year apart), and a visit waiting today.

### 15. Questions, all ruled 2026-11-17

**Ruled:** every recommendation below was accepted as written. In the founder's words: Q1 yes, `NUTRITION` as the twelfth
specialty with a small default section; Q2 yes; Q3 yes, vitals join the visit correction path in R1 with the same reason
and revision trail; Q4 yes, new template versions remove the duplicated fields with removal notes through the adoption
offer, earlier visits keeping their snapshot; Q5 G, P, A; Q6 advice only; Q7 as recommended; Q8 fundal height and fetal
heart rate; Q9 the latest 16 with a count of earlier ones; Q10–Q14 yes, Q12 as a reference line; Q15 WHO four-frequency,
named on screen and print; Q16 both; Q17 yes, building does not wait.

**Sources re-checked 2026-11-17, before R1.** What changed from the first draft:
- ACOG CO 700: the quoted sentence was a paraphrase; it is now the opinion's own words, with its journal citation. The
  thresholds were right; the 28-week caution is added. Read from an archive of acog.org (acog.org itself returned 402).
- WHO BMI: TRS 894 could not be reached directly. The main cut-offs now cite WHO's own NLiS page (which cites TRS 854,
  1995); the obesity classes stay with TRS 894 Table 2.1 as reproduced, and "pre-obese" becomes WHO's current "overweight".
- WHO hearing: the four-frequency average is WHO's **better-ear** grading measure; the record now says it applies the same
  average per ear and shows no grade. Grade bands were not needed and are not quoted.
- ASHA 1990: the 20 dB-per-octave rule and "colour coding is not necessary" are now quoted; a no-response arrow points
  **about 45° outward**, not straight down, as the first draft said.
- ISO 8596:2017 is **withdrawn as a source**: its scope is Landolt-ring testing for certification, "neither intended as a
  standard for clinical measurements". The 6/x notation now cites the ICO standard as published by Colenbrander (1988),
  and the line set is marked as convention for the pilot ophthalmologist (Q17).
- ISO 13666:2019: title confirmed; the design now says the steps and ranges are ours, not the standard's.

| # | Question | Recommendation (ruled as written) |
|---|---|---|
| Q1 | There is **no nutrition specialty**: the eleven fixed codes (F1) have none. Which button does a nutrition doctor see? | Add a twelfth code, `NUTRITION` («تغذية علاجية»), with a small default section (diet history, activity, goals). A CHECK change and one template; otherwise nutrition is only ever under «سجلات أخرى». |
| Q2 | Rows bound to the visit they were entered from (§11.0), so vitals stay single-source and T plots per visit? | **Yes.** From the doctor's record the page reads and corrects; new rows only from a visit. The obstetric episode's facts can be edited from either. |
| Q3 | A completed visit's vitals cannot be corrected today. Add them to the visit correction path, with the same reason and revision trail? | **Yes, in §11's PR**, the first that needs it: a wrong antenatal weight is otherwise uncorrectable. |
| Q4 | OBGYN and OPHTHALMOLOGY templates duplicate the records (LMP, gestational age, gravida, para, abortions, EDD, fundal height, foetal heart; visual acuity, IOP and refraction per eye). Remove them in a new version, with a removal note in the adoption offer? | **Yes**, as Q15 did for PAEDIATRICS. Contraception, pregnancy test, anterior segment, fundus and glasses worn stay in the sections. |
| Q5 | Obstetric history as gravida, para, abortions (as the OBGYN section has), or full GTPAL? | **G, P, A**, as the section and Egyptian practice write it ("G3 P2+0"). |
| Q6 | ACOG's redating thresholds: advice only, or enforced? | **Advice only**; the doctor decides, the override and its reason are recorded. |
| Q7 | Outcomes on closing. | Live birth, stillbirth, miscarriage, ectopic, termination; for a birth, mode (vaginal, assisted vaginal, caesarean). No baby record in this release. |
| Q8 | Which obstetric numbers feed T beyond weight and BP (already vitals)? | **Fundal height and fetal heart rate.** |
| Q9 | An antenatal card with more than 16 visits. | Print the latest 16 and say how many earlier ones are on the record; one page always. |
| Q10 | Include CF, HM, PL, NPL and the x/60 lines below 6/60? | **Yes**; they are what a low-vision eye is recorded as. |
| Q11 | BMI category from age 18, and none below? | **Yes**, until a BMI-for-age reference is licensed. |
| Q12 | Target weight: a reference line on the weight trend, or a series? | **A reference line**; it is a goal, not a measurement. |
| Q13 | Diet plans: fixed meal headings plus pre-fill from the previous plan, no saved templates per doctor in v1? | **Yes.** Saved plans like prescription favourites can follow. |
| Q14 | Masking symbols in v1 (a "masked" tick per cell)? | **Yes**; an audiogram without them is ambiguous wherever masking was used. |
| Q15 | PTA as WHO's four-frequency average (500, 1k, 2k, 4k) or the classic three-frequency (500, 1k, 2k)? | **Four-frequency (WHO 2021)**, named on screen and print. |
| Q16 | The audiogram prints on the visit report beside the ENT findings (English, as the report is) **and** on its own Arabic sheet? | **Both**: the report carries the visit, the sheet goes home. |
| Q17 | The pilot doctors' reading. | The obstetric, eye and hearing ranges above are reasonable defaults; a pilot OBGYN and ophthalmologist reading §11–12 before rollout, as Q5 of §7 did for dental. Building does not wait. |

### 16. PR split, estimates, and the breaks each must survive

Every PR carries a screen: each waits for a preview, auto-merge off.

| PR | Delivers | Days | Breaks that must fail |
|---|---|---|---|
| R1 | Shared: the header button by specialty and «سجلات أخرى»; vitals in the visit correction path (Q3). §11 obstetrics: episode, antenatal rows, card, OBGYN v-next, T series, seed | 4.5 | reception reading or writing is refused by the API; a re-save without a reason is refused; a correction is visible in the audit; the card prints alone on one page; an empty record prints nothing; EDD (LMP + 280, override recorded) and gestational week pinned by unit tests |
| R2 | §12 eyes: rows, prescription sheet, OPHTHALMOLOGY v-next, IOP series, seed | 3 | the same five; an axis with a zero cylinder, or none with a cylinder, is refused |
| R3 | §13 nutrition: rows, diet sheet, BMI, `NUTRITION` code if ruled, seed | 3 | the same five; BMI and its category pinned at every boundary (18.4/18.5, 24.9/25.0, 29.9/30.0, 34.9/35.0, 39.9/40.0); no height, no BMI |
| R4 | §14 hearing: audiogram, chart, PTA, report placement, sheet, seed | 3.5 | the same five; PTA pinned, and none when a frequency is missing; the chart's geometry pinned (one octave = 20 dB) |

**Total ≈ 14 days.**

**R1, as built (2026-11-17).** `modules/obstetrics/`: `pregnancy.ts` (pure dates), `pregnancy-record.ts`, two append-only tables
(`pregnancy_episode_entries`, `antenatal_entries`). The record opens in a drawer from the patient header, as V's does; on the
visit screen the drawer edits weight and BP through the screen's own vitals and autosave, so the visit stays their only
writer. The header shows the doctor's specialty's record and puts the rest under «سجلات أخرى» (`records/RecordsMenu.tsx`).
Visit corrections carry vitals as a `visit_revisions` row (`changedFields: ["vitals"]`). T gains a `RECORD` source. The card
is `AntenatalCard.tsx`, proven one page by `e2e/antenatal-card-one-page.spec.ts`. Reads are not `READ_SENSITIVE`-audited, as V's are not.

**R2, as built (2026-11-18).** `modules/ophthalmology/`: `eye-exam.ts` (the acuity scale and the prescription's rules, pure), one append-only
table `eye_exam_entries` whose CHECKs repeat those rules. The API and the screens name the eyes `od` and `os`, as an optician writes
them; the columns keep `right_*` and `left_*`. IOP per eye joins T. The sheet (`SpectacleSheet.tsx`) prints the latest examination with
a prescription, its grid at most 120 mm wide, proven by `e2e/spectacle-sheet-one-page.spec.ts`.

**R4, as built (2026-11-19).** `modules/ent/`: `hearing.ts` (the cells' steps and PTA, pure) and one append-only table `hearing_entries`, the
audiogram one JSON object whose thresholds a CHECK holds to −10…120 in 5 dB steps. The chart (`features/hearing/Audiogram.tsx`) is
drawn from `audiogram-geometry.ts`, one octave as wide as 20 dB is tall, pinned by a test; the ears' colours are tokens
(`--color-ear-right`, `--color-ear-left`). The ears stay `right`/`left` (the `rtl-allow-physical` hatch, anatomy not layout), unlike
the eyes' `od`/`os`, which opticians write. The visit report prints the audiogram inside the ENT section, about 48 mm high at the 47 mm
width cap; the Arabic sheet prints it 90 mm high, proven with a full grid by `e2e/hearing-sheet-one-page.spec.ts`; the print
stylesheet's 60 mm cap on charts excepts that sheet. PTA per ear joins T (`hearing`, `ptaRight`, `ptaLeft`); the sheet sends as `HEARING`.

## 17. Sending a patient sheet on WhatsApp (brief of 2026-11-18)

Every Arabic patient sheet that prints alone gets «إرسال واتساب» beside «طباعة»: the vaccination report, the dental treatment
plan, the antenatal card, the spectacle prescription, and R3's diet plan when it lands. It is the documents link's mechanism
(token, consent check, retries, expiry), not a new channel. Rulings of 2026-11-18, asked before the build: **a new template,
held until approved** (`visit_documents_v2` names the prescription, investigations and sick leave, and would misdescribe these),
and **sent only from inside a visit**, so the link keeps its shape: it names a visit, and the visit names the patient.

**17.1 How a sheet becomes a document.** `POST /patient-sheets/send` (`{ appointmentId, kind }`, the visit found from its appointment) builds the sheet's content on the server, from
the same reader the screen prints from (`getVaccinationRecord`, `getPregnancyRecord`, `getEyeRecord`, the visit's dental plan), and
stores it whole in one append-only row of `patient_sheet_sends`: kind, visit, patient, who sent it, when, the content as JSON, and
its message intent. The link opens that row, so the patient reads the sheet exactly as it stood when the doctor pressed send:
a later correction does not reach a message already sent. Clinic identity, logo, signature and stamp are read when opened, as the
visit papers' link reads them. *Rejected:* rendering the live record (the patient would see entries added after the send) and
taking the content from the browser (the screen would author what the clinic sends under its own name).

**17.2 Who may send, and what refuses.** `visits.write`, the visit visible to the caller (`visitScope`), a visit in draft or
completed, and for a specialty record the record gate (§11.0): a doctor sends only the records whose specialty is assigned to them.
Refused before anything is written: no WhatsApp consent on the patient (`SHEET_SEND_NO_CONSENT`, 422); an empty sheet, the same
emptiness that prints nothing (`SHEET_EMPTY`, 422). Reception never sends: it holds no clinical read.

**17.3 What the patient sees.** A template message, `patient_sheet_v1`: «مرحباً {{1}}، أرسلت لك {{2}} {{3}}. يمكنك فتحه وتحميله من
الرابط أدناه، والرابط صالح لمدة {{4}} يوماً.» (first name, clinic, the sheet's Arabic title, 30), with a URL button to `/s/<token>`.
The page shows that one sheet, rendered by the same component the doctor prints, with «تحميل PDF» made by the same renderer the visit
papers use. Nothing else of the visit is on it. Every refusal is the same 404, the link's existing rule.

**17.4 Held, and said so.** A send is accepted and stays PENDING, never skipped, when: the template's approved name is not yet in
`WHATSAPP_PATIENT_SHEET_TEMPLATE` (as BOOKING_CONFIRMED waits), or the clinic has no active WhatsApp connection. The response says
which (`HELD_TEMPLATE`, `HELD_NO_CONNECTION`), the button's line says it in words, and the intent is retried hourly. A held sheet
expires 7 days after the send (a week-old sheet is better reprinted); the link itself, once sent, lasts 30 days.

**17.5 Audit of each send.** The `patient_sheet_sends` row is the record: who, when, which sheet, which visit, what it said, and its
intent, whose status (sent, held, failed, expired) is the delivery's outcome. It is append-only and audited by `audit_row_change`
like every clinical table, and under each button the visit screen shows that sheet's latest send, its time and its state
(`GET /patient-sheets?appointmentId=`). The review seed sends one spectacle prescription under a fixed, review-only link.

**17.6 Build and breaks.** One PR, a screen (auto-merge off, preview). A new intent kind, `PATIENT_SHEET`, because VISIT_DOCUMENTS is
one message per visit, dedupes on the appointment, and opens only a completed visit's three papers; the token table gains
`sheet_send_id`, and each public route refuses the other's tokens. Breaks that must fail: a send with no consent is accepted; a held
send is skipped or reported as sent; the link's page renders anything but the stored sheet; a visit-papers token opens a sheet.

## Thinner strokes (ruled 2026-11-26)

Every chart stroke is thinner, through one token, `CHART_STROKE` in `design-system/chart-stroke.ts`: the trend line and its
markers 1.25 (were 2), the axis and crosshair 0.75 (were 1), a pie slice's edge 0.5 (was 1). The trends and pie specs assert
each element reads the token and that each width is below the old one. The pie is now one component (`design-system/PieChart.tsx`)
shared by the expenses pie and the accounting screen's two income pies. The audiogram's strokes are not charts in this sense
and are unchanged; that is open for a ruling.

## The audiogram's palette, and income by the bill's lines (ruled 2026-11-26, on the #323 preview)

- **The audiogram keeps its stroke widths** and takes the clinical convention in the design palette: the right ear in the
  palette's red (`--color-danger`) with O markers, the left ear in its blue (`--color-info`) with X markers, the grid in
  muted ink (`--color-ink-subtle` at 35%) and every label in `--color-ink-muted`. The two ear-only tokens are removed. The
  spec `audiogram-palette.spec.tsx` pins the colour, marker and width of each ear and the tone of every line and label.
- **Income by service type follows the bill's lines.** A receipt against a bill of several lines is shared between their
  service types in proportion to each line's amount, largest remainder first, so the shares sum to the receipt to the minor
  unit (`billing/income-by-line.ts`). Signed adjustment lines and the bill's discount fall pro rata. A line with no service
  (a material or a hand-written line) is «مواد وبنود أخرى». A receipt whose bill has no lines, written before lines existed,
  keeps the booked service's type; a receipt with no visit stays «دون زيارة». Proved by a two-service bill of 33,333 and
  66,667 against a 40,000 receipt: 13,333 and 26,667, where the booked-service rule put all 40,000 under one type.
- **Accepted as built on the #323 preview at `18837b8` (2026-11-27):** a receipt whose bill has no lines keeps counting
  under the booked service's type.
