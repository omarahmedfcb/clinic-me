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
  /**
   * The path this section lives at, once it exists. Absent means "not built yet", which is what
   * renders the disabled span and the قريبًا badge rather than a link that goes nowhere.
   */
  path?: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: "shell.nav.today", path: "/day" },
  // A week or month calendar. Badged "قريبًا" and deliberately kept: the founder removed this on
  // 2026-09-03 and reversed himself the same day — "a week or month calendar is a real gap for
  // reception, not a convenience. A patient calls asking 'when is my appointment next week' and the
  // day view makes that a hunt. It's deferred, not cancelled, and the badge was honest." Scoped
  // into Phase 5. The badge stays for deferred work; it comes off only for cancelled work.
  { key: "shell.nav.appointments", capability: "appointments.read" },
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
  { key: "shell.nav.queue", capability: "appointments.read", path: "/queue" },
  { key: "shell.nav.patients", capability: "patients.browse", path: "/patients" },
  // The doctor's section: reading clinical content, which reception must never see (CLAUDE.md).
  // The قريبًا badge came off when the screen shipped — for work that lands, never for work that
  // is merely deferred (the founder's distinction, ruled 2026-09-03).
  { key: "shell.nav.visits", capability: "visits.readContent", path: "/visits" },
  // The desk is reached from a charge, so the nav item is the review queue and the payments
  // section keeps its badge until a payments *list* exists to link to (Phase 5 has a screen per
  // charge, not a ledger). The badge is honest for deferred work -- the founder's 2026-09-03 rule.
  { key: "shell.nav.payments", capability: "payments.record" },
  { key: "shell.nav.review", capability: "clinicSettings.manage", path: "/price-review" },
  { key: "shell.nav.schedules", capability: "doctorSchedules.manage", path: "/schedules" },
  { key: "shell.nav.services", capability: "services.manage", path: "/services" },
  // `users.manage` rather than `appointments.write`: the list is readable by anyone who can book,
  // but the only action on the screen is deactivation, and that is what the capability has to
  // match. A link that opens a screen whose every control is refused is worse than no link.
  { key: "shell.nav.doctors", capability: "users.manage", path: "/doctors" },
  { key: "shell.nav.users", capability: "users.manage" },
  // The قريبًا badge came off when the screen shipped (PR 7h). It comes off for work that lands,
  // and stays on for work that is deferred — the founder's distinction, ruled 2026-09-03.
  { key: "shell.nav.settings", capability: "clinicSettings.manage", path: "/settings" },
  // Q38 removed «بيانات الطبيب المطبوعة» from the sidebar. Its fields are on the doctor's own
  // record in the Doctors screen, where the rest of that record already lives; a doctor edits their
  // own from the account menu, which is where a person's own details belong rather than in a list
  // of sections about the clinic.
];

/** Which sections this permission summary makes visible. `none` hides; `own` and `full` show. */
export function visibleNavItems(permissions: Record<string, string>): NavItem[] {
  return NAV_ITEMS.filter((item) => item.capability === undefined || permissions[item.capability] !== "none");
}
