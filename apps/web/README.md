# @clinic-os/web

React + Vite frontend. Arabic and right-to-left by default.

## Run it

```bash
cd apps/web
npm ci          # first time only
npm run dev
```

Opens <http://localhost:5173> automatically. The only page that exists today is the **component
gallery** at `/` — Phase 1, Checkpoint 4, first piece. There is no login page and no application
shell yet.

## Scripts

| | |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck then production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | `tsc --noEmit` |

## RTL

`dir="rtl"` and `lang="ar"` are set on `<html>` in `index.html`, before the first paint — not
applied by JavaScript after mount, and not a toggle.

All spacing and positioning uses **CSS logical properties** (`ps-`/`pe-`, `ms-`/`me-`,
`inset-inline-*`, `text-start`/`text-end`) rather than physical left/right, per `ARCHITECTURE.md`
§2: *"RTL via CSS logical properties, not a mirrored stylesheet."* One stylesheet serves both
directions.

Runs of digits — phone numbers, money, times — are wrapped in `.numeric`, which sets
`direction: ltr; unicode-bidi: isolate`. Without it a leading `+` on a phone number jumps to the
wrong end of the string when it sits inside Arabic text.

## Where things live

```
src/
├── design-system/   Button, fields, overlays, display primitives, Toast
├── features/        mirrors apps/api/src/modules/
│   └── gallery/
├── i18n/            ar.ts — Arabic strings and the appointment-status map
└── lib/
```
