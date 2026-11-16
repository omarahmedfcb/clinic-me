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
