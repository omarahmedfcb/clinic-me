# Simplified inventory — design

Status: approved design, with the founder's rulings on PR #309 recorded in §9. Release 2, after attendance.

The clinic's consumables, stocked per branch:
- items added by the admin;
- stock in by purchase invoices, each line a batch with its own expiry;
- stock out from the visit screen's consumables section at visit completion, earliest expiry first;
- adjustment by hand with a reason;
- warnings on the admin home, a stock report and a monthly movement report.

Saving a purchase invoice writes one consumables row to the expense ledger (`docs/EXPENSES-DESIGN.md`).

**Not linked to drugs or prescriptions in any way, and never charged to the patient**: clinics price materials inside
the service. There is no supplier module, no camera scanning and no multi-warehouse beyond one stock per branch.

---

## 1. What exists, and what is left alone

- **`chargeable_materials`**, and the `MATERIAL` charge-line source, stay untouched and unused. They are for selling,
  which this ruling excludes. Rejected: reusing them as the item table, which would carry a price nobody charges.
- **Visit completion** is when stock moves. Draft saves never move stock, exactly as prescription lines are retyped
  until completion.
- **Attachments** are patient records: `attachments.patient_id` is required, and they are read under
  `visits.readContent`. A purchase invoice photo is not a patient's file. It reuses the **storage layer**:
  - the local or S3 backend;
  - upload limits and type checks;
  - the backup and the restore drill's file check.
  It does not reuse the table. It lives in a small `office_files` table shared with expense attachments, the way the
  team-messages store sits apart from patient files. §9 Q1.

## 2. Items

The admin adds each item with:
- **name**;
- **unit** (box, piece, pack, bottle; the clinic's choice; no conversions between units);
- **brand**;
- **barcode**: a text field, unique per clinic, optional;
- **reorder level**;
- **expiry-warning days**.

**The barcode field accepts a USB keyboard-wedge scanner.** Such a scanner types the code and presses Enter, so the
field needs no driver: Enter in it submits a lookup. On the purchase invoice, a scanned code finds the item, or offers
«صنف جديد بهذا الباركود».

**Reorder level, by default, is 10% of the last purchased quantity** of that item in that branch, rounded up. An explicit
level typed by the admin replaces the default. An item never purchased has no default, so it is never "low".

**Expiry-warning days** default to **60**.

The item list is clinic-wide; the stock is per branch (§3).

## 3. Stock, batches and consumption

- **Every purchase invoice line is a batch**, held in one branch: quantity, unit price, expiry date (optional, since
  gauze has none).
- **A batch's remaining quantity** is the sum of its movements, kept by a trigger in the same transaction. It is never
  written by the application, so two completions at once cannot lose an update.
- **Consumption takes the earliest expiry first** among that branch's batches with stock. A batch without an expiry
  goes last.
- **Expired batches are skipped by default.** Taking the earliest expiry literally would consume expired material
  first, which a clinic must not use on a patient. An expired batch stays on the warning list until the admin adjusts it
  out (§9 Q2).
- **Visit completion is never refused over stock.** A doctor finishing a visit is not stopped by a count.
  - If the branch's batches cannot cover a quantity, the rest is recorded as a **shortfall** movement with no batch.
  - On-hand then reads negative, and the shortfall heads the admin's warnings until a purchase or an adjustment
    settles it (§9 Q3).
- **Stock per branch.** Movements and batches carry their branch. A visit consumes from the branch the visit is in.
  Moving stock between branches is not designed: it would be two adjustments with a reason (§9 Q4).

## 4. Purchase invoices

**The screen:**
- **Supplier name**: free text, with autocomplete from the clinic's earlier invoices. Matching uses the clinic-name
  search's Arabic folding, but the name is stored exactly as typed. There is no supplier record.
- **Purchase date** and **branch**.
- An optional **photo** of the paper invoice.
- **Lines** of item (picked or scanned), quantity, unit price and expiry date.
- The total, computed as quantity × unit price per line, in minor units of the tenant's currency.

**Saving writes, in one transaction:**
- the invoice;
- its batches and their `PURCHASE` movements;
- **one expense row**, category consumables, for the invoice total, on the purchase date, in the invoice's branch,
  referencing the invoice.

**An invoice is never edited.** A wrong one is **voided** with a reason, while none of its batches has been consumed. The
void writes reversing movements, and voids its expense row (`EXPENSES-DESIGN` §2; "voided" ruled on the #317 preview, 2026-11-22). Once a batch has been drawn from,
only adjustments correct it (§9 Q5).

## 5. Consumables on the visit

- **A «المستلزمات» section** on the visit screen. It is a collapsible section like the others from #308. The doctor picks
  items, by name or scanned barcode, with quantities.
- Saved with the draft and freely changed until completion.
- **At completion, inside the completion transaction:**
  - each line draws from stock (§3), exactly once per visit and item, by a unique key;
  - a retried completion, or a revision of a completed visit, cannot draw twice.
- **No default consumables per service, and no charge line**, as ruled.
- The section goes through the doctor's visit endpoints, under `visits.write`. Reception does not see a visit's
  consumables. The admin's reports show quantities per item and branch, never per patient.

## 6. Adjustments, warnings and reports

**An adjustment** is the admin entering an item, a branch, a batch, a signed quantity and a required reason (damaged,
expired, count correction, or other with text).
- Down draws from the named batch.
- Up adds to a named batch, or to a new batch with an expiry and no purchase price, valued at the item's last price.
- Each adjustment is an audited row, insert-only.

**Admin home warnings:**
- items at or below their reorder level, per branch, with negatives and shortfalls first;
- batches whose expiry falls within that item's warning days, counted in clinic dates;
- expired batches still holding stock.

**The stock report:** per branch or all, per item: on-hand, value at purchase price (each batch's remaining quantity ×
its unit price, summed), nearest expiry. Printable A4.

**The monthly movement report:** per item and branch, in quantity and value:
- opening;
- purchased;
- consumed in visits;
- adjusted in and out;
- shortfall;
- closing.

Values are at each batch's own purchase price, so the report is exact, not an estimate.

## 7. Tables, and permissions

All are tenant-scoped with RLS, audited, and added to the registries. Branch-stamped: invoices, batches, movements and
visit consumables.

| Table | Columns (beyond id, tenant_id, created_at) | Constraints |
|---|---|---|
| `inventory_items` | name, unit, brand, barcode, reorder_level (nullable), expiry_warning_days (default 60), active, updated_at | barcode unique per tenant when present |
| `purchase_invoices` | branch_id, supplier_name, purchased_on, office_file_id (nullable), total_minor, currency, entered_by_user_id | insert only |
| `purchase_invoice_voids` | invoice_id (unique), reason, voided_by_user_id | refused once any of its batches has been consumed |
| `stock_batches` | invoice_id (nullable, for an adjustment batch), item_id, branch_id, quantity, unit_price_minor, currency, expiry_date (nullable), remaining | remaining is written only by the movement trigger |
| `stock_movements` | batch_id (nullable for a shortfall), item_id, branch_id, kind (`PURCHASE`, `CONSUMPTION`, `SHORTFALL`, `ADJUSTMENT`, `VOID`), quantity (signed, non-zero), reason (required for `ADJUSTMENT` and `VOID`), visit_id, invoice_id, created_by_user_id | insert only; sign checked by kind; unique (visit_id, item_id) for consumption |
| `visit_consumables` | visit_id, item_id, quantity | rewritten freely while the visit is a draft, frozen at completion |
| `office_files` (shared with expenses) | storage_key, mime_type, size_bytes, file_name, uploaded_by_user_id | |

| Capability | OWNER | ADMIN | DOCTOR | RECEPTIONIST | AI_AGENT |
|---|---|---|---|---|---|
| `inventory.purchase`: enter and void purchase invoices | FULL | FULL | NONE | NONE, **grantable** from the staff drawer | NONE |
| `inventory.manage`: items and adjustments | FULL | FULL | NONE | NONE | NONE |
| `inventory.read`: warnings, stock report, movement report | FULL | FULL | NONE | NONE | NONE |

- The grant uses the per-membership mechanism designed once, in `ATTENDANCE-DESIGN` §7. **No grant mechanism exists
  today**; that section explains why it is new.
- The doctor's consumables section and its item picker (name, unit, and whether the branch has stock) are under
  `visits.write`, so they add no capability.
- **OWNER is FULL for purchase entry, like the admin** (founder's ruling on the #320 preview, 2026-11-25): in a small
  clinic the owner often buys the supplies. The receptionist keeps it by grant only. This replaces the first design's
  NONE, which had treated purchase entry as desk work.

## 8. Screens, and the estimate

**Screens:**
1. **Items:** the list (name, brand, unit, on-hand per branch, reorder level and its source, low badge), and the add and
   edit drawer with the barcode field.
2. **Purchase invoice:** supplier autocomplete, date, branch, photo, scanned or picked lines, the total; and the void
   action with a reason.
3. **Purchase invoices list**, filtered by month, branch and supplier text.
4. **Adjustment** dialog.
5. **An item's history:** batches with their remaining quantity and expiry, and every movement.
6. **Stock report** and **monthly movement report**, both printable A4.
7. **Admin home:** the low-stock, expiring and expired cards.
8. **Visit screen:** the «المستلزمات» section.
9. **Staff drawer:** the purchase grant on a receptionist, counted in attendance's estimate.

**Estimate.** Working days at this project's pace, with the gate, breaks and one preview round. The founder's review
time is not included. The grants mechanism and `office_files` are counted elsewhere.

| Part | Days |
|---|---|
| Migration: items, invoices, voids, batches, movements, visit consumables, the remaining-quantity trigger; registries and coverage specs | 2.5 |
| Consumption at completion: earliest expiry first, expired skipped, shortfall, exactly once, concurrency spec; completion's existing specs run again with stock | 3 |
| Purchase invoice save with its expense row, void rule, default reorder level, supplier autocomplete | 2 |
| Adjustments | 1 |
| Reports: stock value and monthly movement, with exact-value tests | 2 |
| Endpoints and integration tests: permissions, the receptionist grant, branch scope, 404 across tenants | 3 |
| Screens 1–8 and their specs, the barcode input (a scanner simulated as typed text plus Enter), A4 reports | 7.5 |
| Preview, review round, fixes | 2 |
| **Total** | **23 working days** |

It depends on the expense ledger, and on the grants mechanism for the receptionist grant. The main risk is visit
completion: it is the busiest transaction in the system, and every completion spec is rerun with stock on.

## 9. The founder's rulings on PR #309 (2026-11-21)

1. **The invoice photo lives in `office_files`,** on the attachments' storage and backup layer, as proposed.
2. **Expired batches are skipped** by consumption.
3. **Completion is never refused over stock;** a shortfall is recorded and warned.
4. **A move between branches is two adjustments with a reason.** No transfer screen.
5. **An invoice is voided only before any of its batches is used;** afterwards, adjustments only.
6. **The receptionist's purchase grant uses the approved grants mechanism** (`ATTENDANCE-DESIGN` §7, §9.6).

## 10. As built, and what is open

**As built (2026-11-24):**
- **Screens.** «المخزون» holds items and the two reports, for the owner and admin. «فواتير الشراء» is its own page, under
  `inventory.purchase`: the owner's and the admin's, and a receptionist's once granted. So no one sees two invoice lists.
- **Quantities are whole units** of the item's own unit. A half box is not representable; the unit is chosen to avoid one.
- **"Expired" means after the expiry date,** in the clinic's dates. A batch expiring today is still drawn, and is shown as
  expiring.
- **Concurrency.** Two completions drawing the same item in the same branch serialise on a transaction-scoped advisory
  lock. Without it, the second read a stale count and hit the `remaining >= 0` CHECK; the spec watched that happen.
- **A new batch from an adjustment** is valued at the item's last purchase price, in any branch, and at 0 if never
  bought.
- **Supplier autocomplete** folds Arabic as the clinic-name search does, and Latin case too.
- **«شراء»** on the items tab and on «فواتير الشراء» opens a new purchase invoice, for a holder of `inventory.purchase`.
  Each line is an item picked or scanned, or a new item created inline and saved in the invoice's own transaction, for
  `inventory.manage` only; a barcode already taken refuses the whole invoice.
- **The supplier's invoice number is required,** trimmed, shown on the invoice list, and written into the expense row's
  note as `<supplier> #<number>`. Invoices saved before the column existed read `UNRECORDED`.
- **Item names print as typed** on both reports.

**The founder's rulings on the #320 preview (2026-11-24):**
1. **The two inventory A4 reports are Arabic,** the fifth exception to Q45 (`PHASE-4.md`): internal paper, labels
   `translatorFor("ar")`, digits Latin.
2. **A receptionist holding the purchase grant never creates an item,** inline or from an unknown barcode. Item creation
   stays with `inventory.manage`; at the desk an unknown barcode keeps telling the receptionist to ask an administrator.
3. **Purchase invoices stay on their own page,** «فواتير الشراء», not a tab of «المخزون».

**The founder's ruling on approving the #320 preview (2026-11-25):**
4. **The owner holds `inventory.purchase` at FULL,** like the admin (§7), so «شراء» and «فواتير الشراء» show to the owner;
   the receptionist holds it by grant only. Q27's disabled «قريبًا» stock button on the visit screen is removed.

**The founder's ruling of 2026-11-26, reversing ruling 3:**
5. **«فواتير الشراء» is a tab of «المخزون»,** between the items and the reports, not its own page. The sidebar's
   «المخزون» opens for a holder of `inventory.read` or `inventory.purchase`, so a receptionist granted purchases still
   reaches it, on the invoices tab alone, with no items or reports. `/purchases` is gone.
