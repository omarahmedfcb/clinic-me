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
  { key: "shell.nav.appointments", capability: "appointments.write" },
  { key: "shell.nav.queue", capability: "appointments.queueActions", path: "/queue" },
  { key: "shell.nav.patients", capability: "patients.write" },
  // The doctor's section: reading clinical content, which reception must never see (CLAUDE.md).
  { key: "shell.nav.visits", capability: "visits.readContent" },
  { key: "shell.nav.payments", capability: "payments.record" },
  { key: "shell.nav.reports", capability: "reports.financial" },
  { key: "shell.nav.schedules", capability: "doctorSchedules.manage", path: "/schedules" },
  { key: "shell.nav.services", capability: "services.manage", path: "/services" },
  { key: "shell.nav.users", capability: "users.manage" },
  { key: "shell.nav.settings", capability: "clinicSettings.manage" },
];

/** Which sections this permission summary makes visible. `none` hides; `own` and `full` show. */
export function visibleNavItems(permissions: Record<string, string>): NavItem[] {
  return NAV_ITEMS.filter((item) => item.capability === undefined || permissions[item.capability] !== "none");
}
