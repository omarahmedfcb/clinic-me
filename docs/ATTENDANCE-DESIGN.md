# Staff attendance and salaries — design

Status: approved design, with the founder's rulings on PR #309 recorded in §9. Release 2, after expenses.

Staff check in and out on an attendance page: on their own phone, or on a kiosk at reception with a PIN. The admin
works from a monthly timesheet per branch, marks holidays, leave, rest days and lateness in the grid, and pays the
month from a small calculator. Paying writes one salaries row to the expense ledger (`docs/EXPENSES-DESIGN.md`) and
locks that person's month.

**Doctors have no attendance in this release.** Nothing here reads or writes a doctor's schedule.

---

## 1. Who is staff

- **A staff record is not a login.** Nurses, assistants and cleaners never sign in, so the staff screen gains people
  without a membership. A receptionist or an admin who is staff has a staff record **linked** to their membership,
  which is what lets them check in from their own phone.
- A staff record holds only what the ruling names:
  - full name;
  - branch;
  - **usual hours per day**;
  - **weekly rest day**;
  - an optional link to a membership;
  - a four-digit **PIN**, set by the admin, for the kiosk;
  - active or inactive.
- **No shift start time, by ruling.** So lateness is never computed: the admin marks it (§4).
- A membership that has a doctor record cannot be linked to a staff record, so a doctor never acquires attendance by
  the back door.
- One staff record belongs to one branch. Someone who works in two branches has two records (§9 Q1).

## 2. Checking in and out

**The attendance page** is `/attendance`, in the app.

**Self mode** is for a signed-in member whose membership is linked to a staff record. It is a page they bookmark on
their phone: one large button reading «تسجيل الحضور» or «تسجيل الانصراف», today's times, and nothing else.

**Kiosk mode** is the same page on the reception device:
- A signed-in RECEPTIONIST or ADMIN switches it on with «وضع الحضور». The page then lists the branch's active staff by
  name.
- A person taps their name, enters their four-digit PIN, and is checked in or out. The page returns to the list after
  five seconds.
- Leaving kiosk mode needs the signed-in user's own password, so a staff member at the kiosk cannot reach the desk
  behind it.

**Every check-in and check-out records:**
- the **server's time**, never the device's, with its clinic date in `tenants.timezone`;
- the device's **browser location** (latitude, longitude and accuracy), or the fact that location was refused or
  unavailable;
- the mode, self or kiosk, and in kiosk mode the signed-in user at the kiosk;
- the address and user agent of the request.

**Location never refuses.** Each branch has an attendance point and a radius, set by the admin, defaulting to the
branch's existing map coordinates and **200 metres**.
- A check-in is **verified** when the reported position is within the radius and its accuracy is no worse than the
  radius.
- Otherwise it is **unverified**: outside the radius, too inaccurate, location refused, or the branch has no point set.
  It is recorded exactly the same way and shown to the admin with its reason. It is never refused.

**The PIN:**
- Stored as an argon2 hash, as passwords are.
- Four digits is 10,000 guesses, so five wrong PINs for one person within 15 minutes locks that person's kiosk
  check-in for 15 minutes and tells the admin.
- A PIN identifies, it does not prove. Kiosk mode records which signed-in user was at the device, and the location
  check covers the rest.

**Rules:**
- A person has at most one open session; a database constraint enforces it.
- Several sessions in a day are summed.
- A session past midnight belongs to the clinic date of its check-in.
- A forgotten check-out stays open and counts zero hours until the admin closes it in the grid.

## 3. The day, for one person

| Status | When |
|---|---|
| Rest | the person's weekly rest day, or a day the admin marked rest |
| Holiday | the admin marked the day a holiday, for the branch or for this person |
| Leave | the admin marked leave |
| Present | at least one session, whatever else is marked. A present rest or holiday day counts its hours as overtime (§9 Q4) |
| Absent | none of the above and no session, on a past day |

- **Worked hours** are the sum of closed sessions.
- **Overtime hours** are worked hours minus usual hours, when positive, per day. On a rest or holiday day, every worked
  hour is overtime.
- **Lateness** is minutes the admin marked. It is never computed, because no start time exists.

## 4. The timesheet: the admin's screen

- **Branch and month pickers, plus a date filter** (from–to inside the month), above a grid: staff are rows, days are
  columns.
- **Each cell** shows check-in and check-out, worked hours, and a small mark for unverified, open, late, leave, rest or
  holiday. Tapping a cell opens its detail: every session with time, location, distance, mode and verified state.
- **The grid is edited freely, in the cells** (ruled 2026-11-21): check-in and check-out times, lateness minutes,
  and leave, rest and holiday marks are changed directly where they are shown. There is **no required reason and no
  confirmation dialog**; the note field is optional. A column header marks the whole branch's day a holiday.
- **Behind the grid, every change is still a new row** with the admin and the time; nothing is edited or deleted.
  Undoing a mark is another row that withdraws it. The cell's history lists every change, and so does the person's own
  record.
- The person's own screen shows every mark and correction on their record, with who made it. A correction made behind
  someone's back is what the trail exists to prevent.

## 5. The salary calculator, below the grid

For one person and month, for a holder of `salaries.pay`:

| Line | Rule |
|---|---|
| Monthly salary | typed by the admin |
| Working days | days in the month − rest days − holiday days |
| Hourly rate | salary ÷ (working days × usual hours per day) |
| Overtime | overtime hours × hourly rate × **multiplier** (typed, default **1**) |
| Absence deduction | absent days × usual hours per day × hourly rate |
| Lateness deduction | lateness minutes ÷ 60 × hourly rate |
| **Computed total** | salary + overtime − absence − lateness |
| **Amount paid** | typed by the admin, prefilled with the computed total, and may differ |

- **Leave is paid:** a leave day is a working day that is not deducted (§9 Q3).
- All money is integer minor units in the tenant's currency. Each line is rounded half-up once, and the total is the
  sum of the rounded lines, so what is printed adds up.
- **«صرف الراتب»** writes, in one transaction:
  - a **salary payment** row, holding every figure above as it was shown, the multiplier, the amount paid, who and when;
  - **one expense row**, category salaries, amount the amount paid, branch the person's, referencing the payment;
  - the **lock**.
- **The lock:** from then on, a database trigger refuses any session, mark or correction for that person in that
  month.
- **Reopening a paid month** (ruled): only the owner, by voiding the payment with a reason. One transaction writes the void,
  the void of its expense row (`EXPENSES-DESIGN` §2), and lifts the lock. The admin then pays the month again.

## 6. Tables

All are tenant-scoped with RLS, audited, and added to `tenant-scoped-models.ts`, `branch-stamped-models.ts` and the
audit-trigger count.

| Table | Columns (beyond id, tenant_id, created_at) | Constraints |
|---|---|---|
| `staff_members` | branch_id, full_name, membership_id (nullable, unique), hours_per_day (numeric 3,1), rest_weekday, pin_hash, pin_failed_count, pin_locked_until, active, updated_at | hours in (0, 24]; a linked membership has no doctor record; a linked membership holds that branch |
| `attendance_sessions` | staff_member_id, branch_id, clinic_date, checked_in_at (default `now()`), checked_out_at; per end: latitude, longitude, accuracy_m, location_state (`VERIFIED`, `OUTSIDE`, `INACCURATE`, `REFUSED`, `UNAVAILABLE`, `NO_POINT`), mode (`SELF`, `KIOSK`), actor_user_id, ip, user_agent | one open session per staff member; out after in; check-out sets its fields once |
| `attendance_marks` | staff_member_id (nullable for a branch holiday), branch_id, clinic_date, kind (`HOLIDAY`, `LEAVE`, `REST`, `LATENESS`, `CHECK_IN_SET`, `CHECK_OUT_SET`, `WITHDRAW`), minutes, at (for the set kinds), withdraws_mark_id, session_id, note, marked_by_user_id | insert only; refused in a locked month |
| `salary_payments` | staff_member_id, branch_id, month (first day), salary_minor, working_days, hourly_rate_minor, overtime_hours, multiplier, overtime_minor, absence_minor, lateness_minor, computed_minor, paid_minor, currency, issued_by_user_id | one unvoided payment per (staff_member_id, month), which is the lock; insert only |
| `salary_payment_voids` | salary_payment_id (unique), reason (required), voided_by_user_id | OWNER only; insert only; voids its expense row in the same transaction |
| `branches` (existing) | + attendance_latitude, + attendance_longitude, + attendance_radius_m (default 200) | radius 25–5000 |

## 7. Permissions added to `permissions.ts`

| Capability | OWNER | ADMIN | DOCTOR | RECEPTIONIST | AI_AGENT |
|---|---|---|---|---|---|
| `attendance.self`: check in and out, and read one's own record | NONE | OWN | NONE | OWN | NONE |
| `attendance.kiosk`: run kiosk mode on a device | NONE | FULL | NONE | FULL | NONE |
| `attendance.manage`: staff records, PINs, branch point, the timesheet, marks | FULL | FULL | NONE | NONE | NONE |
| `salaries.pay`: the calculator and issuing payment | FULL | FULL by default, **revocable by the owner** | NONE | NONE | NONE |

- `OWN` means a membership linked to a staff record, scoped at the lookup, so another person's record is 404, not 403.
- Reception sees only their own record; doctors have none, as ruled.
- A timesheet reader without `salaries.pay` sees the grid without the calculator and without any salary figure.
- Every new route gets its `branch-enforcement.ts` entry.
- `AI_AGENT` holds none of them.

**Revoking `salaries.pay` needs something that does not exist yet.** The ruling says "the owner can revoke it" and,
for inventory, "grantable to RECEPTIONIST from the staff drawer like the other grantable permissions". **There are no
other grantable permissions.** The matrix is per role only. `Membership.permissionsOverride` is a column nothing reads
(`permissions.ts`: "intentionally not resolved"), and the staff drawer grants nothing today.

Both rulings therefore need one new, narrow mechanism, `membership_capability_grants`:
- Each row is (membership, capability, effect `GRANT` or `REVOKE`), who and when. It is insert-only; a withdrawal is a
  new row.
- **A fixed whitelist** in `permissions.ts` of the only pairs allowed:
  - (RECEPTIONIST, `inventory.purchase`, GRANT), set by OWNER or ADMIN;
  - (ADMIN, `salaries.pay`, REVOKE), set by OWNER only.
- Anything else is refused by a database CHECK as well as the code.
- The permission guard and `GET /me`'s permission summary read the grants. That is one indexed query per request, so
  a revocation takes effect on the next request, not at the next login.

This touches permissions in a new way, which CLAUDE.md reserves for the founder (§9 Q6). It is estimated once here and
reused by inventory.

## 8. Screens, and the estimate

**Screens:**
1. `/attendance`: self mode, and kiosk mode with its name list and PIN pad.
2. **Staff screen:** «إضافة موظف بلا حساب»; on each staff record, hours per day, rest day, branch, PIN set and reset, and
   the link to a login. On a receptionist's drawer, the inventory-purchase grant. On an admin's drawer, visible to the
   owner only, the salary-payment revocation.
3. **Branch settings:** the attendance point, from the map coordinates or «استخدم موقع هذا الجهاز», and the radius.
4. **The timesheet:** the grid with its date filter, marks and cell detail.
5. **The calculator** under the grid, with «صرف الراتب» and a printable A4 payslip.
6. **My attendance:** the person's month, with every mark and correction.

**Estimate.** Working days at this project's pace, with the gate, breaks and one preview round. The founder's review
time is not included.

| Part | Days |
|---|---|
| The grants mechanism: table, whitelist CHECK, guard and `/me`, the two drawer controls, tests and breaks (shared with inventory, counted here) | 3 |
| Migration: staff, sessions, marks, salary payments, branch point, the lock trigger; registries and coverage specs | 2.5 |
| PIN (hash, throttle, lockout, alert) and kiosk mode | 2 |
| Location recording and verification | 1 |
| The day and month computation and the calculator, with a table-driven unit spec per rule | 3 |
| The owner's void of a paid month and the void of its expense row; the 90-day position clearing job | 1.5 |
| Endpoints and integration tests: self, kiosk, 404 for others, branch scope, marks, lock, payment writing its expense row | 3 |
| Screens 1–6 and their specs | 7 |
| Preview, review round, fixes | 2 |
| **Total** | **25 working days** |

It depends on the expense ledger existing first. The risks are the calculator (a wrong number is a wage dispute; it gets
its unit spec before any screen) and the grid (the largest interactive screen in the app).

## 9. The founder's rulings on PR #309 (2026-11-21)

1. **Someone working in two branches has two staff records.**
2. **Verified check-in stays as proposed:** within the radius, and accuracy no worse than the radius.
3. **Leave is paid:** a working day, never deducted.
4. **Hours worked on a rest day or holiday are all overtime.**
5. **A paid month is reopened only by the owner voiding the payment with a reason**, which voids its expense row
   and lifts the lock (§5). "Voided", not "reversed", per `EXPENSES-DESIGN` §2 (ruled on the #317 preview, 2026-11-22).
6. **The per-membership grants mechanism of §7 is approved as designed.**
7. **Staff positions are cleared after 90 days;** the verified state is kept. A daily job clears latitude, longitude and
   accuracy on older sessions.
8. **The timesheet is edited freely in its cells,** with no required reason and no confirmation dialogs, while every
   change stays a row behind the grid, shown on the cell and on the person's own record (§4).

Release 2: built after the handoff, expenses first, then attendance, then inventory.
