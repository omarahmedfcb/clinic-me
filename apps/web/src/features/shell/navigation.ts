import type { TranslationKey } from "../../i18n/strings.ts";

/**
 * The sidebar's sections, and which capability each one needs to appear.
 *
 * None of these screens exist yet — they are Phase 2 and later. They are listed anyway because the
 * shell's job in Phase 1 is to be reviewed, and a sidebar with one item does not show whether the
 * layout works or whether a receptionist and a doctor see different things.
 *
 * ## Capability, not role
 *
 * A `role: ["DOCTOR"]` list would be a second copy of the §8 matrix, kept by hand, in the frontend.
 * It would drift the first time the matrix changed and nothing would notice. Naming the capability
 * means the sidebar follows the matrix wherever it goes.
 *
 * **This is a display decision and nothing else.** `GET /auth/me` returns the permission summary as
 * a display hint (permissions.ts says so at length), and hiding a link is not access control. Every
 * one of these screens will carry `@RequirePermission()` on its own routes when it exists. A user
 * who guesses a URL must be stopped by the server, not by the absence of a link.
 */
export interface NavItem {
  key: TranslationKey;
  /** The §8 capability that makes this section visible. Undefined means everyone sees it. */
  capability?: string;
  /** Any one of these makes it visible instead, for a section whose tabs each need their own (ruled 2026-11-26). */
  anyOf?: readonly string[];
  /**
   * The path this section lives at, once it exists. Absent means "not built yet", which is what
   * renders the disabled span and the قريبًا badge rather than a link that goes nowhere.
   */
  path?: string;
  /**
   * Paths under a **different** prefix that still belong to this section — `/charges/:id` is the
   * desk, which is «المدفوعات». A nested path under `path` needs no entry: that is matched already.
   */
  owns?: readonly string[];
  /** HOME-DESIGN §7: folded into «إدارة العيادة» for a practising owner or admin. A list, not derived from the matrix. */
  group?: "admin";
  /** DESIGN-SYSTEM.md §4: the folded group's unlabelled sections, in `ADMIN_SECTIONS` order; a separator opens each. */
  section?: (typeof ADMIN_SECTIONS)[number];
}

export const ADMIN_SECTIONS = ["people", "operations", "records"] as const;

/** The folded group's order as ruled (DESIGN-SYSTEM.md §4); the flat sidebar keeps NAV_ITEMS order. Unlisted keys follow, as listed. */
const FOLDED_ORDER: readonly TranslationKey[] = [
  "shell.nav.dashboard", "shell.nav.patients",
  "shell.nav.users", "shell.nav.doctors",
  "shell.nav.schedules", "shell.nav.services", "shell.nav.timesheet", "shell.nav.inventory",
  "shell.nav.reports", "shell.nav.audit", "shell.nav.messages", "shell.nav.settings",
];

export function foldedGroupOrder<T extends Pick<NavItem, "key">>(items: readonly T[]): T[] {
  const rank = (item: T) => (FOLDED_ORDER.includes(item.key) ? FOLDED_ORDER.indexOf(item.key) : FOLDED_ORDER.length);
  return items.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index).map(({ item }) => item);
}

/**
 * Which nav item a path belongs to, or null when it belongs to none.
 *
 * Prefix-matched on a path segment boundary, so `/patients` claims `/patients/<id>` and could never
 * claim a future `/patients-archive`. The longest match wins, so a nested section can be carved out
 * of a broader one later without the broader one swallowing it.
 */
export function activeNavKey(path: string): TranslationKey | null {
  let best: { key: TranslationKey; length: number } | null = null;
  for (const item of NAV_ITEMS) {
    for (const owned of [item.path, ...(item.owns ?? [])]) {
      if (owned === undefined) continue;
      if (path !== owned && !path.startsWith(`${owned}/`)) continue;
      if (best === null || owned.length > best.length) best = { key: item.key, length: owned.length };
    }
  }
  return best?.key ?? null;
}

/**
 * Routes the shell renders that deliberately belong to no sidebar section.
 *
 * Listed rather than defaulted, because "no section is highlighted" is indistinguishable from a
 * missing `owns` entry — which is the bug this pair exists to catch. `shell-navigation.spec.ts`
 * fails the build when a route in `AppShell` is neither owned by an item nor named here.
 */
export const UNMAPPED_ROUTES: readonly string[] = [
  // The account menu, not a section of the clinic (Q38).
  "/me",
  // F3b: a doctor's own specialty fields, reached from «بياناتي».
  "/me/section-templates",
  // «مساعدة», 2026-09-15. A static page in the sidebar's foot, below the rule — not a section, and
  // deliberately not in NAV_ITEMS: the brief for the rebrand was that the sections stay as they are.
  "/help",
  // The desk is charge-scoped and opens from a payments row; it is «المدفوعات» and is listed as
  // owned there, so it does not appear here.
];

export const NAV_ITEMS: readonly NavItem[] = [
  // «اليوم» is the home screen (founder's review of #290, 2026-11-15); the day view it used to open is part of today.
  { key: "shell.nav.today", path: "/", owns: ["/day"] },
  // «المواعيد» left the sidebar the same day: the month book opens from the home's «استعراض الشهر» and from the queue, and
  // its route is still guarded here, by the queue's own capability.
  // **`appointments.read`, and the capability it names has been wrong twice for the same reason.**
  //
  // "The queue is read-only for an owner" is the ruling: the owner loses the moves and keeps the
  // board. Gating this link on `appointments.queueActions` would hide the board — that was caught.
  // It was then gated on `appointments.write`, which was right until later the same day, when
  // `appointments.write` was split into a read half and a write half and the owner lost the write
  // half. From that moment this line hid the queue from the only role the sentence above is about,
  // and nothing failed: the sidebar is a display decision, so a wrongly hidden section produces a
  // green suite and a missing link.
  //
  // The rule the two mistakes share: **a link is gated by the capability of the thing you go there
  // to SEE, never by the capability of an action offered once you arrive.** The actions inside the
  // screen gate themselves.
  { key: "shell.nav.queue", capability: "appointments.read", path: "/queue", owns: ["/appointments"] },
  // HOME-DESIGN §8: the owner's blocks, first in the group; gated on what its limit-requests block reads, owner and admin only.
  { key: "shell.nav.dashboard", capability: "clinicSettings.manage", path: "/dashboard", group: "admin" },
  { key: "shell.nav.patients", capability: "patients.browse", path: "/patients", group: "admin" },
  // The doctor's section: reading clinical content, which reception must never see (CLAUDE.md).
  // The قريبًا badge came off when the screen shipped — for work that lands, never for work that
  // is merely deferred (the founder's distinction, ruled 2026-09-03).
  { key: "shell.nav.visits", capability: "visits.readContent", path: "/visits" },
  // «مرضاي» (#286 review): the longest match wins, so /visits/patients/<id> highlights this, not «الكشوف».
  { key: "shell.nav.myPatients", capability: "visits.readContent", path: "/visits/patients" },
  // **`payments.read`, not `payments.record`** — R2 gives an admin the screen and not the act, and
  // the rule two items above is the one that decides it: a link is gated by the capability of what
  // you go there to see. The desk opens from a row here. The قريبًا badge came off because the
  // screen shipped, which is the only reason it ever comes off.
  // `/charges/:id` is the desk, which is where a payments row leads and so is the same section.
  { key: "shell.nav.payments", capability: "payments.read", path: "/payments", owns: ["/charges"] },
  { key: "shell.nav.schedules", capability: "doctorSchedules.manage", path: "/schedules", group: "admin", section: "operations" },
  { key: "shell.nav.services", capability: "services.manage", path: "/services", group: "admin", section: "operations" },
  // `users.manage` rather than `appointments.write`: the list is readable by anyone who can book,
  // but the only action on the screen is deactivation, and that is what the capability has to
  // match. A link that opens a screen whose every control is refused is worse than no link.
  { key: "shell.nav.doctors", capability: "users.manage", path: "/doctors", group: "admin", section: "people" },
  // The badge came off when the screen shipped (PR 10) — for work that lands, never for work that
  // is merely deferred.
  { key: "shell.nav.users", capability: "users.manage", path: "/users", group: "admin", section: "people" },
  // Phase 5 PR 14. `reports.financial` is NONE for reception and **own** for a doctor, who sees
  // their own patients' figures and is told on the screen that is what they are looking at.
  // Ruled 2026-11-26: «المحاسبة», holding the payments report and «المصروفات» as tabs; a reader of either opens it.
  { key: "shell.nav.reports", anyOf: ["reports.financial", "expenses.read"], path: "/reports", owns: ["/expenses"], group: "admin", section: "records" },
  { key: "shell.nav.timesheet", capability: "attendance.manage", path: "/timesheet", group: "admin", section: "operations" },
  // Ruled 2026-11-26: «فواتير الشراء» is a tab here, so a receptionist granted purchases opens «المخزون» on that tab alone.
  { key: "shell.nav.inventory", anyOf: ["inventory.read", "inventory.purchase"], path: "/inventory", group: "admin", section: "operations" },
  // Phase 5 PR 11. `auditLog.read` is the capability of the thing you go there to see — which is
  // the rule two items above, and the only control on the screen is a filter.
  { key: "shell.nav.audit", capability: "auditLog.read", path: "/audit-log", group: "admin", section: "records" },
  // The قريبًا badge came off when the screen shipped (PR 7h). It comes off for work that lands,
  // and stays on for work that is deferred — the founder's distinction, ruled 2026-09-03.
  // Step 8 C (ruling D): messages from the system's operator, to the clinic's admins. In-system only, never WhatsApp.
  { key: "shell.nav.messages", capability: "clinicSettings.manage", path: "/messages", group: "admin", section: "records" },
  { key: "shell.nav.settings", capability: "clinicSettings.manage", path: "/settings", group: "admin", section: "records" },
  // Q38 removed «بيانات الطبيب المطبوعة» from the sidebar. Its fields are on the doctor's own
  // record in the Doctors screen, where the rest of that record already lives; a doctor edits their
  // own from the account menu, which is where a person's own details belong rather than in a list
  // of sections about the clinic.
];

/** Which sections this permission summary makes visible. `none` hides; `own` and `full` show. */
export function visibleNavItems(permissions: Record<string, string>): NavItem[] {
  return NAV_ITEMS.filter((item) => mayOpenItem(item, permissions));
}

const holds = (permissions: Record<string, string>, capability: string): boolean => (permissions[capability] ?? "none") !== "none";

const mayOpenItem = (item: NavItem, permissions: Record<string, string>): boolean =>
  item.anyOf !== undefined ? item.anyOf.some((capability) => holds(permissions, capability))
    : item.capability === undefined || permissions[item.capability] !== "none";

/** HOME-DESIGN §7: an owner or admin holding a doctor record, which `/me` shows as `visits.readContent` (granted only by that record). */
export const foldsAdminGroup = (role: string, permissions: Record<string, string>): boolean =>
  (role === "OWNER" || role === "ADMIN") && (permissions["visits.readContent"] ?? "none") !== "none";

export const adminGroupMemoryKey = (userId: string): string => `sidebar-admin-open:${userId}`;

/** Where a screen the caller may not open sends them, and where a fresh login lands. */
export const HOME_PATH = "/";

/**
 * The route guard: a path is open when the section that owns it (same match as `activeNavKey`) is one the caller may see.
 * One rule for links and screens, so a visible link never redirects and a hidden one never renders.
 */
export function canOpen(path: string, permissions: Record<string, string>): boolean {
  const key = activeNavKey(path);
  const item = NAV_ITEMS.find((candidate) => candidate.key === key);
  return item === undefined || mayOpenItem(item, permissions);
}
