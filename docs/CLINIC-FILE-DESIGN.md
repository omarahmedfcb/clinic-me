# The clinic's file (G1)

The operator console is organised around one clinic's file. G1a puts the commercial model of `PRICING.md` §1 on it;
G1b adds the view-only clinic list, G1c the screens. This document holds G1's rulings; status lives in git.

## G1a: the commercial model

**The package is derived, never stored.** `packageFor(tenants.max_doctors)`: 1–3 is package 1, 4–8 package 2, 9+
package 3 (`commercial-package.ts`). Derived from the *allowed* count, not the active one, because the allowance is what
was sold. Rejected: a stored package column, which could disagree with the allowance it is priced on.

**The allowed doctor count is `tenants.max_doctors`, enforced like `max_branches`.** The service refuses an active doctor
past it with `DOCTOR_LIMIT_REACHED` under the clinic's row lock (`doctors/doctor-limit.ts`); the trigger
`doctors_within_max_doctors` refuses the same write when the service is bypassed. Every change is an append-only
`doctor_limit_changes` row with who and why. A clinic asks for more through `doctor_limit_requests`, `branch_requests`'
shape: one pending at a time, approved or refused (with a reason) by the operator, an approval naming its change.

Rulings, by the founder:
- **Any active doctor record counts,** an admin- or owner-doctor (release D) included (2026-11-03).
- **A clinic already past one doctor at migration is allowed exactly its active doctors,** so nothing live breaks on
  deploy (2026-11-03). Proven in `doctor-limit-migration.integration.spec.ts`.
- **A new clinic is allowed 1,** like `max_branches` (2026-11-04). Rejected: 3, package 1's top, which would let a
  clinic grow without the operator ever seeing it.
- **Lowering the allowance below the active doctors deactivates nothing;** only a doctor becoming active past it is
  refused (2026-11-04). Rejected for G1a: refusing the lower value, and a grace period like branches step 6.3.
- **The multi-branch add-on is read from `max_branches > 1`,** not stored (2026-11-04). Rejected: its own flag, a second
  source that could disagree with the limit.

**The caps and the city are the operator's fields on `platform_clinic_files`:** `storage_cap_mb` and
`ai_scribe_hours_cap`, null until set, because `PRICING.md` §4 has ruled no defaults; `city` is the operator's filter
field for G1b, not something the clinic manages. Nothing meters usage against the caps yet: accepted until `PRICING.md`
§4 is ruled, and the measurement is the meter item after the rollout (ruled 2026-11-04).

**One source for the subscription.** The file's save no longer accepts the discount or the range: the renewal
(`POST …/renewal`) is the only writer of `subscription_starts_on` and `renewal_on`, and nothing writes
`discount_percent`, which stays as a column because a financial record is never deleted. The console's two inputs for
them went with G1a (ruled 2026-11-04), so the screen and the API agree from the same commit.

**The clinic's trail never names the client file** (ruled 2026-11-04). A renewal's audit row in the clinic's trail is a
`subscription` entity carrying only `firstPaidDay` and `lastPaidDay`. Since #251 it had been `platform_clinic_files` with
the operator's name, contradicting the older guard that no test had exercised on a renewed clinic.

**`max_doctors` is protected as `max_branches` is,** by no clinic-side route writing it; accepted, and listed as open in
`SECURITY-REVIEW.md` A01.

## G1b: the clinic list

**View-only, every filter, a name search and the count** (`GET /platform/clinic-list`). The facts come from one definer
function, `platform_clinic_list_facts()`: active doctors, active branches, a WhatsApp-connected flag and the active
doctors' specialty codes, so nothing in its return type can widen into a record. Filtering is pure
(`clinic-list-filter.ts`) and takes the clock as a parameter.

- **Subscription** has five states, not four: running, ending (inside the 14-day notice window of #254), ended, no
  range, and **not started**, a range whose first day is ahead. Without the fifth those clinics would match no filter.
- **WhatsApp** filters on the operator's switch (enabled) or a live connection (connected). **Branches**: single or
  multi by active branches, not by `max_branches`.
- **Specialties** are a clinic's active doctors' fixed codes (F1); free-text `doctors.specialty` is not searched.
- **Name search** is a case-insensitive substring over the Arabic and English names. **Tracked for after the G1 preview**
  (ruled 2026-11-04): folding on both sides through one shared normaliser — ا/أ/إ/آ, ي/ى, ة/ه, tatweel removed — because
  Egyptian clinic names are spelled both ways. Its own PR, with its false positives listed.

## G1c: the screens

- **The list only views.** Name, status, subscription, size (package, active and allowed doctors) and last activity,
  every G1b filter, the count; each row opens the file. The old plan-price column is gone with it: it computed the
  superseded model (`PRICING.md` §4).
- **The file is its own page,** `/platform/clinics/<id>`, reachable by link and the browser's back. It holds every action:
  suspend, WhatsApp, the temporary admin password, the package and limits (G1a), the client file and its renewal, the
  branch limit and history, and messages. Messages there go to that clinic only; "all clinics" is not offered on a file.
- **The inbox** holds the cross-clinic queues: the subscription pass report, requests for more doctors, branch
  requests and graces, each row opening the file. The pass report moved into it; while any report awaits
  confirmation, the Inbox tab carries a count badge and a thin bar sits at the top of every page, both gone once it
  is confirmed (ruled 2026-11-04).
- **The clinic admin asks for more doctors where adding one is refused,** in the add-doctor dialog, rather than on a
  settings page they would have to find.

## Carried to G3

- **Editing a doctor still renders `PATCH /doctors/<id> -> 422`** — the detail drawer's save and the doctors page's
  activate toggle — because a refusal body carries a code and no sentence. Since G1c, adding a doctor renders every coded
  refusal as its sentence. Ruled 2026-11-04: the rest belongs to G3's unified user screen, which replaces those forms.
  **Done in G3:** the person screen and the doctors page's activate toggle render a coded refusal as its sentence; the
  API still answers 422.
