# Specialty sections on the visit form (release item F)

Narrowed by the founder on 2026-11-03, and **approved the same day field by field**, with the additions recorded in §4 and
the open questions answered in §10. F1 may start. Specialised components (a tooth chart, growth
charts, a body map, an optical prescription calculator) stay in the next phase (`ARCHITECTURE.md` §20).

## 1. What is decided (2026-11-03)

1. **The visit form stays as it is.** Complaint, history, examination, diagnosis, plan, notes, investigations, vitals,
   follow-up and sick leave keep their fields, endpoints, DTOs and print. Nothing is renamed or moved.
2. **One specialty section** appears under the existing form, chosen by a **fixed-list specialty on the doctor's
   profile**. Today's free-text `doctors.specialty` needs a migration path (§3).
3. **Six to ten uncontested default fields per specialty.** All eleven specialties are proposed in §4 for review.
4. **The doctor adjusts only their own copy** of their specialty's fields. Nobody else's form changes when they do.
5. **The section alone is versioned, and prints as written.** It is not folded into the visit's existing revision
   counter, and a later change to the doctor's copy never rewrites a past visit's section.
6. **A second specialty adds a second section**, never a merged one.
7. **Untouched:** the clinical guards (separate endpoints and DTOs, the Level 2 presence gate, transfers), the 24-hour
   amendment window, and D5's append-only rule.
8. **An operator read, free of patient content,** of the fields doctors added per specialty, so the defaults can be
   improved from what doctors actually add.

Two standing rules apply (`ARCHITECTURE.md` §20): **charting is English-only**, an LTR island in the RTL screen, and a
**specialty is a property that switches fields on, never a copy of the product**.

## 2. What exists today

- `doctors.specialty` is free text, required at creation, and printed nowhere on its own. The seed holds
  «الأمراض الجلدية», «طب الأسرة», «طب الأطفال». The pilot's real values are unknown until Omar's dump arrives.
- `tenants` records no specialty. The specialty is a property of the **doctor**, which suits a polyclinic: one clinic,
  several specialties.
- A visit's clinical text lives in columns on `visits`. Edits after completion write `visit_revisions` (append-only,
  D5), within the completing doctor's 24-hour window (`withinAmendmentGrace`), with a reason.
- Four sheets print: prescription, report, investigations, sick leave (`print-sheet-event.ts`).

## 3. The specialty list, and the free text already stored

**Schema.** A new table `doctor_specialties (doctor_id, code, position)`. `code` is constrained by a CHECK to the eleven
codes in §4, and there is at most one row per `(doctor_id, code)`. Two or more rows mean two or more sections, in
`position` order. `doctors.specialty` stays as the doctor's **own wording**: it is what the profile lines of release C
may print, and nothing reads it to choose fields.

**Migration path.** The migration maps today's free text only where it is an **exact** match, after trimming, against a
small table of known spellings (Arabic and English) for each code. Anything else stays unmapped: that doctor has no
section until an admin picks a specialty in the doctor drawer, which shows a one-line prompt.

What exact matching misses, and why that is intended (per the rule to show false positives and negatives of any
matching rule):

| Stored text | Mapped? | Why |
|---|---|---|
| «الأمراض الجلدية» | yes, `DERMATOLOGY` | exact |
| «جلدية وتجميل» | **no** | not in the table; an admin chooses |
| «باطنة» / «الباطنة العامة» | only the spellings listed | two spellings, two table rows |
| «أطفال وحديثي الولادة» | **no** | could be paediatrics or neonatology; never guessed |

A wrong automatic mapping would put the wrong fields on a doctor's form; an unmapped doctor only lacks a section. So the
migration prefers no mapping to a fuzzy one. **Pre-deploy, for the rehearsal:** list the distinct `doctors.specialty`
values in Omar's dump, so the table of spellings is written against the real data.

## 4. The eleven specialties and their proposed default fields

Field types: `text` (one line), `long` (paragraph), `number` (with a unit), `choice` (a fixed list), `yesno`, `date`.
English labels, as charted. Every field is optional: a section never blocks completing a visit. **Approved 2026-11-03**,
with the founder's additions marked *(added)*.

**1. Dermatology (`DERMATOLOGY`)**: lesion site (text) · morphology (choice: macule, papule, plaque, nodule, vesicle,
pustule, other) · distribution (choice: localised, generalised, symmetrical, dermatomal) · duration (text) · itch (yesno)
· Fitzpatrick skin type (choice I–VI) · previous treatment (text) · photos taken (yesno)

**2. Paediatrics (`PAEDIATRICS`)**: weight (number, kg) · length/height (number, cm) · head circumference (number, cm) ·
feeding (choice: breast, formula, mixed, family diet) · vaccination up to date (yesno) · developmental concerns (text) ·
informant (choice: mother, father, other)

**3. Internal medicine (`INTERNAL_MEDICINE`)**: chronic conditions (text) · current medications reviewed (yesno) · BMI
(number) · random blood glucose (number, mg/dL) · smoking (choice: never, former, current) · systems review (long) · HbA1c (number, %) *(added)*

**4. Family medicine / general practice (`FAMILY_MEDICINE`)**: presenting problem duration (text) · chronic conditions
(text) · smoking (choice) · BMI (number) · screening due (text) · referral needed (yesno)

**5. Obstetrics and gynaecology (`OBGYN`)**: LMP (date) · gestational age (text, weeks+days) · gravida (number) · para
(number) · abortions (number) *(added)* · EDD (date) *(added)* · contraception (text) · pregnancy test (choice: not done, negative, positive) · fundal height (number, cm) ·
foetal heart (choice: not assessed, heard, not heard)

**6. Ophthalmology (`OPHTHALMOLOGY`)**: visual acuity right (text) · visual acuity left (text) · IOP right (number, mmHg)
· IOP left (number, mmHg) · refraction right (text) *(added)* · refraction left (text) *(added)* · anterior segment (long) · fundus (long) · glasses worn (yesno)

**7. ENT (`ENT`)**: ear findings (long) · nose findings (long) · throat findings (long) · hearing complaint (yesno) ·
tinnitus (yesno) · vertigo (yesno) · neck lymph nodes (text)

**8. Orthopaedics (`ORTHOPAEDICS`)**: site (text) · side (choice: right, left, bilateral) · mechanism of injury (text) ·
range of movement (text) · pain score (number, 0–10) *(added)* · swelling (yesno) · neurovascular status (choice: intact, impaired) · imaging reviewed (text)

**9. Cardiology (`CARDIOLOGY`)**: chest pain (yesno) · dyspnoea class (choice: NYHA I–IV) · palpitations (yesno) · ECG
(text) · echo (text) · oedema (yesno) · risk factors (text)

**10. Dentistry (`DENTISTRY`)**: teeth involved, FDI (text) · chief dental complaint (text) · oral hygiene (choice: good,
fair, poor) · gingival status (text) · radiographs (text) · procedure done (text) · anaesthesia (text) *(added)* · next visit plan (text) *(added)*. *The tooth chart is a specialised
component, next phase; until then the FDI numbers are typed.*

**11. Physiotherapy (`PHYSIOTHERAPY`)**: region (text) · pain score (number, 0–10) · range of movement (text) · strength
(text) · session number (number) · exercises given (long) · progress since last session (choice: better, same, worse)

The default list per specialty is **vendor-owned and versioned** (a `specialty_templates` row per code and version), so
changing a default later creates a new version rather than editing what doctors already copied.

## 5. The doctor's own copy

- On first use, the doctor's copy is the current default version for their specialty, stored as a
  `doctor_section_templates` row (`doctor_id`, `code`, `based_on_version`, `fields`).
- The doctor may **hide** a default field, **reorder** fields, and **add** their own (label, type, unit or choices),
  from a screen of their own reached from the account menu, where Q38 put a doctor's own details. An admin cannot edit a
  doctor's copy; the founder's wording is "the doctor adjusts only their own copy".
- A doctor **cannot rename** a default field. A renamed field would no longer mean what the operator read (§8) counts
  it as. Adding their own is the escape.
- Changes apply to **future** sections only. A newer default version is offered, never applied silently.

## 6. The section on a visit

- **Storage:** `visit_specialty_sections (id, visit_id, doctor_id, code, fields_as_used jsonb, values jsonb, revision)`.
  `fields_as_used` is a snapshot of the doctor's copy at the moment the section was opened. That snapshot is what makes
  "prints as written" true: the print reads the snapshot, never the current template.
- **Versioning:** edits after completion write `visit_specialty_section_revisions` (previous values, reason, actor), a
  new table that is **append-only by the same D5 trigger**. D5 itself is not changed; the table is added to the tables
  it guards, and `append-only` conformance specs list it. The visit's own `revision` counter and `visit_revisions` are
  untouched.
- **Amendment window:** the same rule, reused rather than restated: only the completing doctor, within 24 hours, with a
  reason (`withinAmendmentGrace`).
- **Two specialties:** two sections, each with its own snapshot and revisions, in the doctor's `position` order.
- **Who:** a section belongs to the visit's doctor. An admin who also practises (release D) has sections only as that
  doctor.

## 7. Access and print

- **Access:** a section is clinical content. It is read under `visits.readContent` and written under `visits.write`, on
  its **own endpoints with their own DTOs**. It never appears in the reception's appointment detail, the patient's
  documents link, or the queue. The Level 2 presence gate and transfers apply unchanged, because the section is reached
  through the same access check as the visit's content.
- **Print** (ruled 2026-11-03): sections print on the **report** sheet only, **after the examination and the diagnosis and
  before the treatment plan**, as labelled rows from the snapshot. English, as charted. Empty fields are not printed. The prescription, investigations and sick-leave sheets do
  not change.

## 8. The operator's read, free of patient content

A console screen (and a definer function, both-trails per the platform read rules) listing, **per specialty**, the
fields doctors **added** to their copies:

| Shown | Never shown |
|---|---|
| specialty code, added field label, type, how many doctors added it, in how many clinics | any value, any visit, any patient, any doctor's name, any clinic's name |

A label is typed by a doctor, so in principle it could contain a name. **Ruled 2026-11-03:** a label is shown only when at
least **two doctors** added it, which also makes the list about patterns rather than individuals.

## 9. PR split, and what each proves by breaking

| PR | Delivers | Break that must fail |
|---|---|---|
| F1 | `doctor_specialties`, the CHECK, the exact-match migration of free text, and the drawer's specialty picker | a code outside the list is refused by the database; an unknown spelling is left unmapped |
| F2 | `specialty_templates` (the eleven, version 1) and `doctor_section_templates` with the own-copy rules | a doctor editing another doctor's copy is a 404; renaming a default field is refused |
| F3 | `visit_specialty_sections`, the endpoints and the visit-screen section | reception reading a section is refused at the route; a section stores the snapshot it was opened with |
| F4 | revisions and the amendment window; the append-only trigger on the new table | an edit after 24 hours is refused; UPDATE and DELETE on the revisions table raise |
| F5 | the report sheet prints sections as written | changing the doctor's copy after the visit does not change the printed section |
| F3b | the doctor's own-copy screen, from the account menu (ruled 2026-11-03: its own PR, after F3) | another doctor's copy is never offered; a refused rename shows its sentence |
| F6 | the operator's read | no value or visit id leaves the function; a label added by one doctor is not shown |

Each is a screen PR (F1, F3, F3b, F5, F6) or carries one, so each waits for the founder's preview.

**F2, as built.** The eleven lists at version 1; the application role may only read them, by explicit `REVOKE`, since
default privileges grant writes on every new table. Copies are listed, created on first use and edited at
`/me/section-templates` and `/section-templates/:id`, narrowed to the caller's own doctor record; a trigger refuses a
default field renamed, retyped or left out even with the service bypassed. Own labels are refused as `LABEL_NOT_LATIN`.

**F1, as built.** `doctor_specialties` with the CHECK on the eleven codes, one row per code and per position, RLS and audit;
`PATCH /doctors/:id` takes `specialties` (the whole list, in order; empty clears it) and the doctor summary returns it;
the drawer's picker shows all eleven with the order picked and a line when none is. The spellings the migration maps
are listed in it (Arabic, plus English case-folded); the backfill binds the system actor for its session and clears it
after, because a transaction-local binding did not reach the insert under the migration runner.

**F1, as built.** `doctor_specialties` with the CHECK on the eleven codes, one row per code and per position, RLS and audit;
`PATCH /doctors/:id` takes `specialties` (the whole list, in order; empty clears it) and the doctor summary returns it;
the drawer's picker shows all eleven with the order picked and a line when none is. The spellings the migration maps
are listed in it (Arabic, plus English case-folded); the backfill binds the system actor for its session and clears it
after, because a transaction-local binding did not reach the insert under the migration runner.

**F3, as built (2026-11-09).** `visit_specialty_sections` (one row per visit and code; the values column is `field_values`)
with RLS, audit, no DELETE grant, and a trigger that refuses any change to the snapshot or its owner after the insert.
`POST …/sections/open` snapshots each of the visit doctor's specialties once, from their copy or the latest default;
a second open returns what is there. `PUT …/sections/:code` replaces the values, checked against the snapshot alone
(`UNKNOWN_SECTION_FIELD`, `SECTION_VALUE_INVALID`), text kept byte-identical, for the visit's own doctor while the visit is
a draft. `GET` follows the procedures' read rule. A section with no values is empty content: not shown, not printed.
`audit_row_change()` derives the visit's branch for the section tables.

**F3b, as built (2026-11-09).** «حقول تخصصي» at `/me/section-templates`, opened from «بياناتي» by anyone with a doctor
record. Per specialty: the default read-only until «تخصيص الحقول» makes the copy; then hide and move any field, add own
fields (Latin label, type, unit or choices, at most 20) and remove them. Default fields offer no rename and no remove. The
screen asks only for the caller's own copies; every refusal renders as its sentence.

**F4, as built (2026-11-09).** `POST …/sections/:code/amend` with the values and a reason, for the visit's own doctor under
`mayCorrectRecord`, the visit's amendment rule reused unchanged (the 24-hour window, or presence or a transfer grant;
ruled 2026-11-10). A real
change writes one `visit_specialty_section_revisions` row with the values it replaced and bumps the section's `revision`;
no change, including an empty section left empty, writes none. The table is append-only under `forbid_mutation()`. The past
visit's view shows the trail; the printed sheet does not. **The correction screen (ruled 2026-11-10)** sits on the past
visit: for the doctor's own completed visit within that rule, one save with a required reason corrects the visit's text and
its sections (`POST …/visit/:visitId/correction`, one transaction, one revision row per record that changed). Outside the
rule it offers nothing and says why (`GET …/correction`: not their visit, not finished, or outside the rule).
**Ruled 2026-11-11:** the older `POST …/visit/:visitId/amend` and the section amend are own-visit-only too: another doctor's
visit is `NOT_YOUR_VISIT` (403), even with the patient present, where presence had admitted any doctor to the visit text.

**F5, as built (2026-11-09).** The report sheet prints each filled section after the diagnosis and before the plan (the
sheet prints no examination), as labelled English rows from the snapshot, dates written out (Q45c), empty fields and
unfilled sections left out — whichever language the interface is in (ruled 2026-11-09). The sections are reloaded at print
time. The patient's documents link and its PDFs carry none (§7). The other three sheets are unchanged.

**F6, as built (2026-11-09).** `platform_specialty_added_fields()` (definer, active operators only) returns per specialty
the own-field labels, their type, and how many doctors and clinics added them, a label only once two doctors added it.
Labels count as the same after trimming and case-folding (ruled 2026-11-10). The
console's «حقول التخصصات» tab shows it; each view is one READ_SENSITIVE row in the vendor's trail only (a cross-clinic list,
ruled 2026-11-01).

## 10. Rulings on the open questions (2026-11-03)

1. **The fields in §4:** approved as proposed, with the additions marked there: HbA1c (internal medicine), abortions and
   EDD (obstetrics and gynaecology), refraction right and left (ophthalmology), pain score (orthopaedics), anaesthesia and
   next visit plan (dentistry).
2. **The operator's read (§8):** a label shows when at least two doctors added it.
3. **The picker:** a clinic admin does not restrict it; the full list of eleven is always offered.
4. **Print order:** the section prints on the report sheet after the examination and the diagnosis, before the treatment
   plan.
5. **The own-copy screen** (§5) is its own PR, F3b, after F3.
6. **Adopting a newer default version** is built with the first version 2, after the rollout. Until then the copy and
   the list carry `basedOnVersion` and `latestVersion`, and nothing offers an adoption.
7. **Own field labels** are Latin letters, digits and spaces only, refused at the DTO with `LABEL_NOT_LATIN`.

## Arabic labels (ruled 2026-11-26)

- **Every specialty template field shows an Arabic label beside its English one,** «Lesion site · موضع الآفة», on the visit
  screen, the past visit and «حقولي»; the section title follows the screen language. The printed sheet stays English (Q45).
- **The labels live in one map keyed by field key** (`section-templates/field-labels-ar.ts`), and every response that
  returns fields adds `labelAr`. Every key has one English label across all templates and versions, so no template version
  was bumped and no visit's snapshot rewritten; a visit opened years ago shows today's Arabic label for its keys.
- **The guard reads every template version from the database** and fails on any field without an Arabic label, so a
  later migration that adds a field must add its label in the same change (proved by removing `weight`: it named
  `PAEDIATRICS v1: weight`).
- **A doctor's own field has no Arabic label:** it keeps the doctor's Latin label (point 7). The wording of the 84
  labels is drafted, for the pilot doctor to review.

## The screen's language alone, and sections named for what they hold (ruled 2026-11-26, on the #323 preview)

- **Replaces "beside" above.** A specialty section speaks the screen's language alone: Arabic labels on an Arabic screen,
  English on an English one, never both. Every string in it follows: each choice (`CHOICE_LABELS_AR`, keyed by field and
  value, the stored value staying English), yes and no, the dental chart and tooth panel (dentition, its kinds, right,
  left, show and hide, planned and done, the conditions, the note), and a past visit's revision trail. The printed sheet
  stays English. Notation is not translated: FDI tooth numbers, surface letters, the chart's condition marks, units.
- **Each section is named for what it holds:** DENTISTRY «مخطط الأسنان», OBGYN «الفحص النسائي», PAEDIATRICS «فحص الطفل
  والنمو», INTERNAL_MEDICINE and FAMILY_MEDICINE «الفحص السريري», DERMATOLOGY «الفحص الجلدي», OPHTHALMOLOGY «فحص العين»,
  ENT «فحص الأنف والأذن والحنجرة», ORTHOPAEDICS «فحص العظام والمفاصل», CARDIOLOGY «فحص القلب», NUTRITION «التقييم
  الغذائي». Any other code is «فحص» and the specialty's name; today that is PHYSIOTHERAPY, «فحص العلاج الطبيعي».
  PSYCHIATRY and UROLOGY, named in the ruling, are not specialty codes yet; their names wait for the codes.
- **Guards:** the template guard now covers every choice of every version as well as every field, and a render guard
  draws a section of each field kind and the opened dental chart in each language and fails on any word of the other
  script, and checks every code's section name against the ruling.
- **A doctor's own field still shows its Latin label on an Arabic screen,** as there is no Arabic for it.
- **Accepted as built on the #323 preview at `18837b8` (2026-11-27):** the 84 Arabic field labels and the new choice
  labels stand as drafted until the pilot doctor reviews their wording, and a doctor's own field keeps its Latin label.
