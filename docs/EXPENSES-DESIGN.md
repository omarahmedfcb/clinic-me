# Expenses and profit and loss — design

Status: approved design, with the founder's rulings on PR #309 recorded in §6. Release 2, first of the three modules.

A small expense ledger. Two modules write into it, and the admin fills it by hand:
- salaries come from `ATTENDANCE-DESIGN` §5;
- consumables come from `INVENTORY-DESIGN` §4.

On top of the ledger, a profit-and-loss report per branch and date range. Both are for the owner and the admin only.

---

## 1. An expense

| Field | Rule |
|---|---|
| Category | `SALARIES`, `RENT`, `MAINTENANCE`, `CONSUMABLES`, `CLINIC_ASSETS` or `OTHER`, a fixed list as ruled |
| Amount | positive integer minor units, with the tenant's currency snapshotted on the row, as every ledger row is |
| Date | the clinic date it belongs to |
| Branch | required; a clinic with one branch never sees the choice |
| Note | free text, optional |
| Attachment | optional; a photo or PDF of the bill, in `office_files` (`INVENTORY-DESIGN` §1), on the attachments' storage and backup layer |
| Source | `MANUAL`, `SALARY` or `PURCHASE` |
| Reference | for `SALARY` the salary payment (person and month); for `PURCHASE` the purchase invoice. Never both; empty for `MANUAL` |
| Entered by, at | the user, and server time |

## 2. Rules

- **Never edited, never deleted.** These are financial records. A wrong expense is **voided** with a reason, and the
  right one is entered again. The ledger shows voided rows struck through, with the reason and who voided them, and the
  report leaves them out.
- **A row written by a module is voided only through that module.**
  - A salary row goes when its payment is reversed (`ATTENDANCE-DESIGN` §9 Q5).
  - A purchase row goes when its invoice is voided (`INVENTORY-DESIGN` §4).
  - Voiding the expense alone is refused, so the ledger and the module can never disagree.
- **The salary row's date is the day it was paid** (the report is cash-basis), and the row names the month it pays for.
- **The purchase row's date is the purchase date** on the invoice.
- **Cash basis throughout:**
  - income is money received in the range;
  - expenses are money spent in the range;
  - nothing is accrued.
  The report says so in a line under its title.

## 3. The profit-and-loss report

- **Filters:** a branch or all, and a date range in clinic dates.
- **Income:**
  - The **same figure the payments report shows as collected** for the same branch and range: payments by receipt date.
    It reuses that query, so the two can never disagree, and a test pins their equality.
  - **Refunds to patients are their own line, subtracted.** A patient credit returned to the patient (`REFUNDED` in
    `patient-credit.ts`) leaves the till, and the payments report does not subtract it (§6 Q1).
- **Expenses** by category, each with its amount and its share of total expenses.
- **Net:** income − refunds − expenses.
- **The breakdown:** one table, each category with its amount, its share and its count of entries. A row opens the
  ledger filtered to that category and range.
- Printable A4. No charts in this release; CHARTS-DESIGN's rules apply when one is added.

## 4. Tables, permissions, screens

| Table | Columns (beyond id, tenant_id, created_at) | Constraints |
|---|---|---|
| `expenses` | branch_id, category, amount_minor, currency, expense_date, note, office_file_id, source, salary_payment_id, purchase_invoice_id, entered_by_user_id | amount > 0; source matches the references (CHECK); insert only |
| `expense_voids` | expense_id (unique), reason, voided_by_user_id | insert only; refused for a module's row except from that module's own void |
| `office_files` | shared with inventory (`INVENTORY-DESIGN` §7), counted here | |

All are tenant-scoped with RLS, branch-stamped, audited, and added to the registries.

| Capability | OWNER | ADMIN | DOCTOR | RECEPTIONIST | AI_AGENT |
|---|---|---|---|---|---|
| `expenses.read`: the ledger and the profit-and-loss report | FULL | FULL | NONE | NONE | NONE |
| `expenses.record`: manual entries and voids | FULL | FULL | NONE | NONE | NONE |

- A branch-scoped admin sees their own branches only, through the existing enforcement.
- A practising owner's doctor grants add nothing here.
- The payments report's `reports.financial` is unchanged: a doctor's own view of it never reaches the ledger.

**Screens:**
1. **Expenses** (`/expenses`): the ledger, filtered by month or range, branch, category and source. Each row opens to its
   attachment and reference.
2. **Add expense** drawer, including the attachment; and **void** with a reason.
3. **Profit and loss**, a tab of the same page, with the A4 print.
4. **Sidebar:** «المصروفات», inside the admin group (`HOME-DESIGN` §7).

## 5. Estimate

Working days at this project's pace, with the gate, breaks and one preview round. The founder's review time is not
included.

| Part | Days |
|---|---|
| Migration: expenses, voids, `office_files` with storage and backup coverage; registries and coverage specs | 1.5 |
| Manual entry and void; the module-only void rule; the two module writers' hooks, tested from each side | 1.5 |
| The report: income through the payments report's own query, refunds, categories, net; the equality test | 2 |
| Endpoints and integration tests: permissions, branch scope, 404 across tenants, voided rows excluded | 1.5 |
| Screens 1–4, specs, A4 | 3 |
| Preview, review round, fixes | 1.5 |
| **Total** | **11 working days** |

It comes **first** of the three, because salaries and purchases write into it.

## 6. The founder's rulings on PR #309 (2026-11-21)

1. **Refunds to patients are subtracted from income** in the profit-and-loss report, as their own line.
2. **A salary row carries the payment date and references the month** it pays for.
3. ~~**The six fixed categories, and no clinic-defined categories.**~~ **Reversed on the #317 preview (2026-11-22):** see §7.7.

## 7. The founder's rulings before the build's preview (2026-11-22)

4. **The module references exist now:** `salary_payment_id` and `purchase_invoice_id`, the full source-to-reference CHECK and one
   row per reference, written through `writeModuleExpense`. Each module's migration adds its foreign key, and allows the module's
   own void only when its row is reversed; until then a module row's void is refused at the database and over HTTP.
5. **One branch's view does not subtract refunds;** it says they belong to no branch. Only the whole clinic's net subtracts them.
6. **The admin home shows this month's net** (income − refunds − expenses), linking to `/expenses`, under `expenses.read`.

The founder's review of the #317 preview (2026-11-22):

7. **Categories are the clinic's (reversing ruling 3).** The six built-ins stay, seeded for every clinic and never deleted or
   switched off (a CHECK); the admin adds the clinic's own, by an Arabic name unique in the clinic, from the expenses page, and
   switches one off rather than deleting it. `expense_categories` holds both; the ledger, its filters, the report's grouping and
   both module writers read it (a salary row takes `SALARIES`, a purchase row `CONSUMABLES`). A switched-off category takes no new
   entry and stays in the report while it holds spending in the range. A new clinic's built-ins are written by a trigger on its
   default branch, inside `create_default_branch()`, the one place a tenant binds itself; existing clinics by the migration.
   Names match exactly after trimming: «كهرباء» and «الكهرباء» are two categories. Rejected: a trigger on `tenants` (a second
   place a tenant binds itself, which `tenant-self-binding.spec.ts` forbids), and seeding in the clinic-creation code (the seed
   and the test fixtures create clinics without it).
8. **An Excel export on the ledger tab:** one `.xlsx` of the rows under the current filters and range, Arabic headers, right to
   left, dates as date cells, amounts as numbers in the clinic's currency, named `expenses_<from>_<to>.xlsx`. Built with
   `write-excel-file` (one dependency, `fflate`), and read back in the test with `read-excel-file`, a dev dependency.
9. **A small pie of the expenses by category** on the profit-and-loss tab, hand-drawn SVG as the trends are, from the same report,
   so it follows the range and the branch; colours are eight `--color-chart-*` tokens aliasing brand tokens, repeating after eight.
10. **The A4 sheet is Arabic,** the second exception to Q45 (`PHASE-4.md`, beside the day list).
11. **"Voided", per §2,** in `ATTENDANCE-DESIGN` and `INVENTORY-DESIGN`, which had said "a reversing expense row".

## «المحاسبة» (ruled 2026-11-26)

- **The admin sidebar's «التقارير» becomes «المحاسبة»,** at `/reports`, holding three tabs, each shown by capability:
  «لوحة المحاسبة» (the profit and loss with its expenses pie, `expenses.read`), «المدفوعات» (the payments report,
  `reports.financial`) and «المصروفات» (the ledger and categories, `expenses.read`). «المصروفات» is no longer its own
  sidebar entry; `/expenses` opens «المحاسبة» on that tab. A category in the dashboard opens «المصروفات» filtered to it.
- **The payments tab adds two pies for the owner and the admin only** (`reports.financial` at FULL; a doctor's own report
  has none): income by service type and income by doctor. Both draw from the same report, so they follow its period and the
  branch chosen at the top of the shell. The report gains `byServiceType`: each receipt counted under its visit's
  booked service's type, and a receipt with no visit as «دون زيارة». A visit whose charge mixes services is counted
  under the booked one; splitting a receipt across lines is open for a ruling.
- **Reception keeps its own «المدفوعات» entry** (the payments list and the desk), outside «المحاسبة», which it cannot open.
