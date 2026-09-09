import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { cx } from "../../lib/cx.ts";
import { LanguageToggle } from "../auth/LanguageToggle.tsx";
import { DayViewPage } from "../day-view/DayViewPage.tsx";
import { NotificationBell } from "../notifications/NotificationBell.tsx";
import { SupportLink } from "./SupportLink.tsx";
import { QueuePage } from "../queue/QueuePage.tsx";
import { PatientDetailPage } from "../patients/PatientDetailPage.tsx";
import { PatientsPage } from "../patients/PatientsPage.tsx";
import { VisitDraftScreen } from "../visits/VisitDraftScreen.tsx";
import { SchedulesPage } from "../schedules/SchedulesPage.tsx";
import { DoctorsPage } from "../doctors/DoctorsPage.tsx";
import { ServicesPage } from "../services/ServicesPage.tsx";
import { ClinicSettingsPage } from "../settings/ClinicSettingsPage.tsx";
import { DoctorProfilePage } from "../settings/DoctorProfilePage.tsx";
import { useSession } from "../auth/session.tsx";
import { visibleNavItems } from "./navigation.ts";
import { roleLabel } from "../memberships/role-label.ts";

/**
 * The authenticated shell: sidebar, header, tenant switcher, logout.
 *
 * The last screen in Phase 1, and the one that proves the auth work is real — a session that
 * survives, a clinic name that changes when you switch, and a sidebar that differs by role.
 *
 * Nothing here sets a direction. The document carries `dir` and every rule is a logical property,
 * so the English toggle mirrors the whole layout with no second stylesheet
 * (`web-logical-properties.spec.ts` enforces that repo-wide).
 */

/**
 * Path-based navigation, without a router dependency.
 *
 * `App.tsx` said routing "should be introduced by the change that needs it, with its own review" —
 * this is that change, deliberately at its smallest. `pushState` plus a `popstate` listener gives
 * real URLs and a working back button in about fifteen lines. When a second and third screen land
 * and this starts wanting nested routes or params, that is the moment to weigh `react-router`, and
 * it is a dependency decision to bring to the founder rather than take here.
 */
function useCurrentPath(): [string, (path: string) => void] {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = (): void => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (next: string): void => {
    if (next === window.location.pathname) return;
    window.history.pushState(null, "", next);
    setPath(next);
  };

  return [path, navigate];
}

export function AppShell() {
  const { t } = useLocale();
  const [path, navigate] = useCurrentPath();
  const { me, logout, switchTenant, authFetch } = useSession();

  /**
   * The first route with a parameter, which is what the note above anticipated: *"when a second and
   * third screen land and this starts wanting nested routes or params, that is the moment to weigh
   * `react-router`, and it is a dependency decision to bring to the founder rather than take here."*
   *
   * One parameter, matched with one expression, is not yet that moment — adding a routing library
   * for a single `/patients/:id` would be a dependency taken to avoid four lines. It is raised for
   * the founder rather than settled here, and the second parameterised route is when it should be
   * asked again rather than absorbed again.
   */
  const patientId = /^\/patients\/([0-9a-fA-F-]{36})$/.exec(path)?.[1] ?? null;
  // The visit screen is appointment-scoped, like every other clinical route.
  const visitAppointmentId = /^\/visits\/([0-9a-fA-F-]{36})$/.exec(path)?.[1] ?? null;
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(false);

  const items = visibleNavItems(me.permissions);
  const current = me.memberships.find((m) => m.membershipId === me.membershipId);
  const others = me.memberships.filter((m) => m.membershipId !== me.membershipId);

  /**
   * **A membership switcher, not a tenant switcher — 2026-09-06.**
   *
   * A person may now hold two memberships in one clinic: the ruling that took desk and clinical
   * work away from OWNER gives a working owner a second RECEPTIONIST membership to switch into.
   * Labelling a button with `tenantName` alone would then render **the same clinic name twice**,
   * with no way to tell which one you were about to become.
   *
   * So the label carries the role whenever it has to. It carries it only when it has to: a person
   * with one membership per clinic — which is everyone else — keeps the plain clinic name, because
   * "عيادة النيل — مالك" on a button for the only membership you hold in that clinic is noise
   * dressed as precision.
   */
  const labelFor = (membership: { membershipId: string; tenantId: string; tenantName: string; role: string }): string => {
    const sameClinic = me.memberships.filter((m) => m.tenantId === membership.tenantId);
    return sameClinic.length > 1
      ? `${membership.tenantName} — ${roleLabel(membership.role, t)}`
      : membership.tenantName;
  };

  async function onSwitch(membershipId: string): Promise<void> {
    if (switching) return;
    setSwitching(true);
    setSwitchError(false);
    const ok = await switchTenant(membershipId);
    if (!ok) setSwitchError(true);
    setSwitching(false);
  }

  return (
    <div className="min-h-dvh bg-surface-sunken text-ink flex">
      <aside className="hidden w-60 shrink-0 border-e border-border bg-surface md:flex md:flex-col">
        <div className="px-5 py-4 border-b border-border">
          <span className="text-lg font-semibold">Clinic OS</span>
        </div>

        <nav aria-label={t("shell.nav.sectionLabel")} className="flex-1 overflow-y-auto p-3">
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <li key={item.key}>
                {/*
                  A real <a> once the screen exists; otherwise a <span aria-disabled>. A link that
                  goes nowhere is a bug report -- the reviewer clicks it, nothing happens, and they
                  cannot tell "not built" from "broken". The "قريبًا" badge says which.
                */}
                {item.path === undefined ? (
                  <span
                    aria-disabled="true"
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-ink-subtle cursor-default select-none"
                  >
                    {t(item.key)}
                    <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] text-ink-muted">
                      {t("shell.nav.comingSoon")}
                    </span>
                  </span>
                ) : (
                  <a
                    href={item.path}
                    aria-current={path === item.path ? "page" : undefined}
                    onClick={(event) => {
                      // Left-click only, and no modifier: ctrl/cmd-click must still open a tab.
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                      event.preventDefault();
                      navigate(item.path as string);
                    }}
                    className={cx(
                      "flex items-center justify-between rounded-lg px-3 py-2 text-sm",
                      path === item.path
                        ? "bg-surface-sunken font-medium text-ink"
                        : "text-ink-subtle hover:bg-surface-sunken",
                    )}
                  >
                    {t(item.key)}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-3">
          <div className="min-w-0">
            {/* The clinic name is the thing that must visibly change when the membership switches
                — and when two memberships share a clinic, the name alone stops being the thing
                that changed, so the role beneath it is doing that work. */}
            <p className="truncate text-sm font-semibold">{current?.tenantName ?? "—"}</p>
            <p className="truncate text-xs text-ink-muted">
              {me.user.fullName} · {roleLabel(me.role, t)}
            </p>
          </div>

          <div className="ms-auto flex items-center gap-2">
            {others.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="hidden text-xs text-ink-muted sm:inline">{t("shell.switchClinic")}</span>
                {others.map((membership) => (
                  <Button
                    key={membership.membershipId}
                    variant="secondary"
                    size="sm"
                    loading={switching}
                    onClick={() => void onSwitch(membership.membershipId)}
                  >
                    {labelFor(membership)}
                  </Button>
                ))}
              </div>
            )}

            {/* Only for roles that can see a booking -- the same capability the API guards on. */}
            {/*
              `appointments.read`, not `.write`. The two were split on 2026-09-06 and the
              notification routes went to the read side deliberately — dismissing your own
              notification is a personal act, not a desk operation. Gating the bell on the write
              half would have taken an owner's notifications away as a side effect of a ruling
              about who books appointments.
            */}
            {me.permissions["appointments.read"] !== "none" && <NotificationBell />}

            <SupportLink />

            <LanguageToggle inline />

            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              {t("shell.logout")}
            </Button>
          </div>
        </header>

        {switchError && (
          <p role="alert" className="border-b border-border bg-danger-soft px-4 py-2 text-sm text-danger">
            {t("shell.switchClinic.failed")}
          </p>
        )}

        <main className="flex-1 p-6">
          {path === "/day" ? (
            <DayViewPage />
          ) : path === "/queue" ? (
            <QueuePage />
          ) : path === "/schedules" ? (
            <SchedulesPage />
          ) : path === "/services" ? (
            <ServicesPage />
          ) : path === "/doctors" ? (
            <DoctorsPage />
          ) : path === "/settings/doctor" ? (
            <DoctorProfilePage
              authFetch={authFetch}
              membershipId={me.membershipId}
              scope={me.permissions["doctorProfile.manage"] ?? "none"}
            />
          ) : path === "/settings" ? (
            <ClinicSettingsPage authFetch={authFetch} />
          ) : path === "/patients" ? (
            <PatientsPage onOpen={(id) => navigate(`/patients/${id}`)} />
          ) : visitAppointmentId !== null ? (
            <VisitDraftScreen
              authFetch={authFetch}
              appointmentId={visitAppointmentId}
              currency={me.currency}
            />
          ) : patientId !== null ? (
            <PatientDetailPage patientId={patientId} onBack={() => navigate("/patients")} />
          ) : (
            <div className="mx-auto max-w-2xl rounded-xl border border-border bg-surface p-8 text-center">
              <h1 className="text-lg font-semibold">{t("shell.placeholder.title")}</h1>
              <p className="mt-2 text-sm text-ink-muted">{t("shell.placeholder.body")}</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
