// HOME-DESIGN §4: the desk's numbers, then today's and this month's revenue and the alerts the system already raises.
// Revenue is read only under reports.financial "full", so a doctor's own-scoped figure can never stand in for the clinic's.
import { useEffect, useState } from "react";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { loadPaymentsReport } from "../billing/reports-api.ts";
import { loadUnread } from "../operator-messages/operator-messages-api.ts";
import { loadThreads } from "../operator-messages/team-threads-api.ts";
import { DeskHome } from "./DeskHome.tsx";
import { loadPendingLimitRequests, settle } from "./home-api.ts";
import { Section, Tile, Tiles } from "./HomeTiles.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Loaded { todayMinor: number | null; monthMinor: number | null; unread: number | null; limitRequests: number | null }

export function OwnerHome({ authFetch, onNavigate, now }: { authFetch: AuthFetch; onNavigate: (path: string) => void; now: Date }) {
  const { t, locale } = useLocale();
  const { me } = useSession();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const mayReadRevenue = me.permissions["reports.financial"] === "full";

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [day, month, notices, threads, limits] = await Promise.all([
        mayReadRevenue ? settle(() => loadPaymentsReport(authFetch, { period: "DAY" })) : Promise.resolve(null),
        mayReadRevenue ? settle(() => loadPaymentsReport(authFetch, { period: "MONTH" })) : Promise.resolve(null),
        settle(() => loadUnread(authFetch)), settle(() => loadThreads(authFetch)), settle(() => loadPendingLimitRequests(authFetch)),
      ]);
      const threadUnread = typeof threads?.unread === "number" ? threads.unread : null;
      if (!cancelled) setLoaded({
        todayMinor: day?.collectedMinor ?? null, monthMinor: month?.collectedMinor ?? null,
        unread: notices === null && threadUnread === null ? null : (notices ?? 0) + (threadUnread ?? 0), limitRequests: limits,
      });
    })();
    return () => { cancelled = true; };
  }, [authFetch, mayReadRevenue]);

  const money = (minor: number | null) => (minor === null ? null : formatMinor(minor, me.currency, locale));
  const notice = me.subscriptionNotice ?? null;
  return (
    <div className="grid gap-6" data-testid="home-owner">
      <DeskHome authFetch={authFetch} onNavigate={onNavigate} now={now} />
      {loaded !== null && mayReadRevenue && (
        <Section title={t("home.owner.revenue")} testId="home-owner-revenue">
          <Tiles>
            <Tile label={t("home.owner.revenueToday")} value={money(loaded.todayMinor)} onOpen={() => onNavigate("/reports")} testId="home-owner-revenue-today" tone="primary" />
            <Tile label={t("home.owner.revenueMonth")} value={money(loaded.monthMinor)} onOpen={() => onNavigate("/reports")} testId="home-owner-revenue-month" tone="primary" />
          </Tiles>
        </Section>
      )}
      {loaded !== null && (
        <Section title={t("home.owner.alerts")} testId="home-owner-alerts">
          {notice !== null && (
            <p className="rounded-xl border border-danger bg-danger-soft p-3 text-sm text-ink" data-testid="home-owner-subscription">
              {t("home.owner.subscription").replace("{n}", String(notice.daysLeft)).replace("{date}", notice.endsOn)}
            </p>
          )}
          <Tiles>
            <Tile label={t("home.owner.unread")} value={loaded.unread} onOpen={() => onNavigate("/messages")} testId="home-owner-unread" />
            <Tile label={t("home.owner.limitRequests")} value={loaded.limitRequests} onOpen={() => onNavigate("/doctors")} testId="home-owner-limit-requests" />
          </Tiles>
        </Section>
      )}
    </div>
  );
}
