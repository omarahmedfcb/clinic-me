# Refusal codes — the source of truth

Ruled 2026-09-06. **The API returns `{ code, params }` and no human sentence. The client owns every
word a user reads.**

- The codes live in `apps/api/src/common/refusals.ts`; this document is their human-readable face.
- The Arabic and English live in `apps/web/src/i18n/strings.ts` under `refusal.*` and `resource.*`,
  rendered by `apps/web/src/i18n/refusals.ts`.
- `apps/api/test/unit/refusal-codes-conformance.spec.ts` fails the build when a code here has no
  Arabic, when a string exists for a code the API cannot return, and when a controller puts an
  English sentence on the wire.

## The three rules

**1. A code names what the user should DO next, not the noun that was missing.** `NOT_FOUND` is one
code carrying a `resource` param, because "no such appointment" and "no such doctor" ask for the
same next action — look again at what you clicked. A sentence earns its own code only when it asks
for something *different*: `NO_VISIT_YET` means wait, `NO_CONTACT_RECORD` means go and add contact
details, `SCOPE_TOO_NARROW` means ask an administrator.

**2. `params` carries values, never prose.** Numbers, dates, ids, enum members. A phrase cannot be
re-ordered for another language's grammar, and Arabic re-orders a great deal.

**3. Renaming a code is a breaking change; adding one is not.** The client switches on it.

## The codes

`params` lists what a message may substitute. A code with no params has a fixed sentence.

### Booking and the slot engine

| Code | params | What it means | HTTP |
|---|---|---|---|
| `SLOT_TAKEN` | — | Someone booked it between the offer and the insert. Verified by the constraint, not guessed | 409 |
| `CONTENDED` | — | Three attempts all deadlocked. **Not** `SLOT_TAKEN`: nothing established that the slot is gone (D25) | 409 |
| `INVALID_TOKEN` | — | That slot was never offered by this clinic | 400 |
| `EXPIRED_TOKEN` | — | The slot list has expired; ask again | 400 |
| `OUTSIDE_HORIZON` | `limit`, `until` | Beyond the clinic's booking horizon | 400 |
| `RANGE_TOO_LONG` | `limit` | Availability asked for more days than the engine will answer | 400 |

### The appointment state machine

| Code | params | What it means | HTTP |
|---|---|---|---|
| `QUEUE_MOVED_ON` | `status`, `expected` | Someone else moved this appointment while you were looking at it | 409 |
| `GRACE_PERIOD_NOT_ELAPSED` | `at` | Too early to mark a no-show | 422 |
| `REASON_REQUIRED` | — | Cancelling, or requesting a transfer, needs a reason in writing | 400 |
| `ILLEGAL_TRANSITION` | `event`, `status`, `legalFrom` | **Developer-facing.** A caller asked for an edge the state machine does not have | 422 |
| `TERMINAL_STATUS` | `status` | **Developer-facing.** Nothing moves an appointment out of a terminal status | 422 |
| `MISSING_CONTEXT` | — | **Developer-facing.** A transition was called without the facts it needs | 500 |

**The three developer-facing codes render one generic apology**, by ruling: translating *"MARK_NO_SHOW
needs now, scheduledStart and noShowGraceMinutes"* into Arabic would dress a bug up as a decision
somebody at the desk could act on. The code goes to the console; the user gets `refusal.INTERNAL`.

### Things that were not there

| Code | params | What it means | HTTP |
|---|---|---|---|
| `NOT_FOUND` | `resource` | No such thing in this clinic. **404, never 403** — a cross-tenant id must not be confirmed to exist | 404 |
| `NO_VISIT_YET` | — | The appointment exists; no visit has been recorded against it. Different action: wait | 404 |
| `NO_CONTACT_RECORD` | — | No household to attach a policy to. Different action: add contact details first | 422 |

`resource` is one of: `appointment`, `attachment`, `coverage`, `doctor`, `exception`, `membership`,
`patient`, `policy`, `service`, `transfer`, `visit`. An unknown value renders a generic noun rather
than leaving a hole in the sentence.

### Permission and the care relationship

| Code | params | What it means | HTTP |
|---|---|---|---|
| `NOT_A_DOCTOR` | — | Clinical content and attachments are doctor-only (CLAUDE.md) | 403 |
| `NOT_PERMITTED` | — | This patient is not in your care | 403 |
| `NOT_PRESENT` | — | The full record opens while the patient is with you, or under an accepted transfer (D24) | 403 |
| `SCOPE_TOO_NARROW` | — | A clinic-wide action attempted with doctor-scoped permission. Different action: ask an admin | 403 |

### Attachments

| Code | params | What it means | HTTP |
|---|---|---|---|
| `EMPTY_FILE` | — | Zero bytes | 400 |
| `TOO_LARGE` | `limit`, `actual` | Over the size limit | 413 |
| `UNSUPPORTED_TYPE` | — | Not an accepted image or PDF | 415 |
| `HEIC_NOT_CONVERTED` | — | An iPhone photograph that reached the API unconverted | 415 |
| `TYPE_MISMATCH` | `claimed`, `detected` | The declared type and the magic bytes disagree | 415 |
| `VISIT_MISMATCH` | — | That visit belongs to a different patient | 422 |

### Transfers

| Code | params | What it means | HTTP |
|---|---|---|---|
| `ALREADY_OPEN` | — | This patient already has a request waiting for an answer | 409 |
| `ALREADY_DECIDED` | `status` | Answered already; the screen you acted on was out of date | 409 |
| `SAME_DOCTOR` | — | That is the doctor the patient is already with | 422 |

### Clinic management

| Code | params | What it means | HTTP |
|---|---|---|---|
| `ALREADY_A_DOCTOR` | — | That membership already has a doctor record | 422 |
| `OVERLAPPING_TEMPLATE` | — | The hours overlap something already saved for that doctor | 422 |
| `INVALID_WINDOW` | — | The end date is before the start date | 400 |
| `DUPLICATE_POLICY` | — | This patient is already on that policy | 409 |

---

## Migration status, 2026-09-06

**The contract, the renderer and both catalogues have landed. The 46 controller call sites have
not.** They still throw `new …Exception(result.detail)` and put an English sentence on the wire.

`refusal-codes-conformance.spec.ts` carries the exact register — nine controllers, 46 sites — in the
shape `own-capability-enforcement.ts` uses for `NO_CONSUMER`. Migrating a controller fails the test
until its entry is removed, and **adding a new English refusal anywhere fails it immediately**,
which is the half that matters: a register must not become somewhere the problem grows quietly.

What each site needs is the same two things: `refusal(result.code, result.params)` in the controller,
and the service supplying `params` — a `resource` for every `NOT_FOUND`, and the values that the
nine interpolating messages substitute.
