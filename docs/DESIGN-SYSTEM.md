# Design system: density, empty states, contrast, the admin sidebar

Ruled by the founder on 2026-11-29, before the demo recordings, on `develop` at `7e475ab`. The colour tokens live in
`apps/web/src/index.css` (`@theme`); this document records what the polish pass changes and why. Nothing else changes: no
colour family changes and no new pages.

## 1. Density

Cards on the home, dashboard and queue screens had more vertical padding than their content needs. The pass takes about a
third off, through **spacing tokens in `@theme`**, so every screen that uses the shared primitives follows:

| Token | Was | Now | Used by |
|---|---|---|---|
| `--spacing-card-x` / `--spacing-card-y` | `px-5 py-4` (20 / 16 px) | 16 / 11 px | `Card`'s header and body |
| `--spacing-tile-x` / `--spacing-tile-y` | `p-4` (16 px) | 14 / 10 px | `Tile`, a figure and its label |
| `--spacing-row` | `py-3` (12 px) | 8 px | `DataTable` rows and headers, the queue's rows, transfer rows |

- **Compact tiles.** A tile that shows one figure and a label takes the tile padding, and its figure drops from `text-2xl`
  to `text-xl`.
- **The per-doctor booking rows** put the count right beside the doctor's name rather than at the far edge of the row. A
  number at the opposite edge of a wide row reads as belonging to nothing.
- **Left alone:** the visit screen and the timesheet grid. Both are dense by design already, and the grid's cell size is
  part of its legibility.

Rejected: tightening each screen's own classes. That is the drift this was asked to stop; the next screen would copy
whichever spacing it saw last.

## 2. Empty states

A list or section that shows a grey one-liner when empty tells a new clinic nothing about what to do. Every one of these now
uses the shared `EmptyState` (`design-system/display.tsx`), with **one sentence saying what belongs here** and **one
primary action that starts it**:

| Screen | The action |
|---|---|
| Expenses | «إضافة مصروف», opening the add drawer |
| Inventory items | «إضافة صنف» |
| Purchase invoices | «تسجيل فاتورة شراء» |
| Staff («المستخدمون») | «إضافة موظف» |
| A visit's attachments | «رفع ملف» |
| Attendance requests | «الموظفون», where the links that staff send requests through are issued |
| Patients, in a clinic with none yet | «مريض جديد», and the import beside it |
| Schedule exceptions | «إضافة استثناء», which takes the cursor to the form's date |

- **Permissions.** The action appears only to someone who may take it. Without it, the sentence still says what belongs
  here.
- **The guard.** `empty-states.spec.ts` fails on a bare-text empty state in these screens: an `EmptyState` with no
  sentence or no action, or the empty key rendered in a plain paragraph.

Rejected: an illustration per screen. It adds no information, and the brief is a quiet screen.

## 3. Contrast

- **The tokens.** `--color-ink-muted` and `--color-ink-subtle` are raised within the same neutral slate. `ink-subtle`
  measured 4.18 on `green-soft` and 4.43 on `primary-soft`, under WCAG AA's 4.5:1 where it actually sits.
  - `ink-muted`: `#565d64` → `#4b5157`, at least 6.71:1 on every surface;
  - `ink-subtle`: `#697079` → `#5a6168`, at least 5.24:1 on every surface;
  - `ink` itself is unchanged.
- **The test.** `web-contrast.spec.ts` gains a sweep that computes each ink token against each surface token: every
  `surface*`, `day-alt` and every `*-soft`. The listed pairs stay too, for the non-ink colours.
- **Tile labels.** The label under a tile goes up one step, from `text-xs` to `text-sm`.

## 4. The admin sidebar

Within the folded «إدارة العيادة» group, entries fall under three **unlabelled separators**, after «لوحة الإدارة» and
«المرضى», which stay first as ruled on 2026-11-22:

1. **People:** «المستخدمون» (the staff screen) and «الأطباء».
2. **Operations:** «إعدادات المواعيد», «الخدمات», «سجل الحضور» and «المخزون».
3. **Money and records:** «المحاسبة», «سجل التدقيق», «رسائل إدارة النظام» and «إعدادات العيادة».

A separator is drawn only between two visible entries from different sections, so a role that sees one section sees no
stray rule. A non-practising owner's flat sidebar is unchanged. The practising owner's group keeps remembering whether it
was open, per user, as before.

The ruling named "staff" and "users" as two entries. This app has one screen for both, «المستخدمون», so the people section
holds it and «الأطباء».
