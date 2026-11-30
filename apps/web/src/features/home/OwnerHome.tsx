// HOME-DESIGN §4: the desk's numbers, then today's and this month's revenue and the alerts the system already raises.
// Revenue is read only under reports.financial "full", so a doctor's own-scoped figure can never stand in for the clinic's.
import { useEffect, useState } from "react";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { loadPendingCount } from "../attendance/attendance-api.ts";
import { loadPaymentsReport } from "../billing/reports-api.ts";
import { loadProfitAndLoss, thisMonth } from "../expenses/expenses-api.ts";
import { loadWarnings } from "../inventory/inventory-api.ts";
import { loadUnread } from "../operator-messages/operator-messages-api.ts";
import { loadThreads } from "../operator-messages/team-threads-api.ts";
import { DeskHome } from "./DeskHome.tsx";
import { loadPendingLimitRequests, settle } from "./home-api.ts";
import { Section, StatCell, StatStrip, Tile, Tiles } from "./HomeTiles.tsx";
import { Banknote, CalendarCheck, CalendarRange, Hourglass, Mail, Package, PackageX, TrendingUp, UsersRound } from "lucide-react";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Loaded {
  todayMinor: number | null; monthMinor: number | null; netMinor: number | null; unread: number | null; limitRequests: number | null; attendanceRequests: number | null;
  stock: { low: number; expiring: number; expired: number } | null;
}

export function OwnerHome({ authFetch, onNavigate, now }: { authFetch: AuthFetch; onNavigate: (path: string) => void; now: Date }) {
  const { t, locale } = useLocale();
  const { me } = useSession();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const mayReadRevenue = me.permissions["reports.financial"] === "full";
  const mayReadExpenses = me.permissions["expenses.read"] === "full";
  const mayManageAttendance = me.permissions["attendance.manage"] === "full";
  const mayReadStock = me.permissions["inventory.read"] === "full";
  const { from, to } = thisMonth(now);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [day, month, pnl, notices, threads, limits, attendance, stock] = await Promise.all([
        mayReadRevenue ? settle(() => loadPaymentsReport(authFetch, { period: "DAY" })) : Promise.resolve(null),
        mayReadRevenue ? settle(() => loadPaymentsReport(authFetch, { period: "MONTH" })) : Promise.resolve(null),
        mayReadExpenses ? settle(() => loadProfitAndLoss(authFetch, { from, to })) : Promise.resolve(null),
        settle(() => loadUnread(authFetch)), settle(() => loadThreads(authFetch)), settle(() => loadPendingLimitRequests(authFetch)),
        mayManageAttendance ? settle(() => loadPendingCount(authFetch)) : Promise.resolve(null),
        mayReadStock ? settle(() => loadWarnings(authFetch)) : Promise.resolve(null),
      ]);
      const threadUnread = typeof threads?.unread === "number" ? threads.unread : null;
      if (!cancelled) setLoaded({
        todayMinor: day?.collectedMinor ?? null, monthMinor: month?.collectedMinor ?? null, netMinor: pnl?.netMinor ?? null,
        unread: notices === null && threadUnread === null ? null : (notices ?? 0) + (threadUnread ?? 0), limitRequests: limits,
        attendanceRequests: attendance?.pending ?? null,
        stock: Array.isArray(stock?.low) && Array.isArray(stock.expiring) && Array.isArray(stock.expired)
          ? { low: stock.low.length, expiring: stock.expiring.length, expired: stock.expired.length } : null,
      });
    })();
    return () => { cancelled = true; };
  }, [authFetch, mayReadRevenue, mayReadExpenses, mayManageAttendance, mayReadStock, from, to]);

  const money = (minor: number | null) => (minor === null ? null : formatMinor(minor, me.currency, locale));
  const notice = me.subscriptionNotice ?? null;
  return (
    <div className="grid gap-4" data-testid="home-owner">
      <DeskHome authFetch={authFetch} onNavigate={onNavigate} now={now} />
      {loaded !== null && (mayReadRevenue || mayReadExpenses) && (
        <Section title={t("home.owner.revenue")} testId="home-owner-revenue">
          <StatStrip testId="home-owner-revenue-strip" order={7}>
            {mayReadRevenue && <StatCell label={t("home.owner.revenueToday")} value={money(loaded.todayMinor)} onOpen={() => onNavigate("/reports")} testId="home-owner-revenue-today" tone="primary" icon={Banknote} />}
            {mayReadRevenue && <StatCell label={t("home.owner.revenueMonth")} value={money(loaded.monthMinor)} onOpen={() => onNavigate("/reports")} testId="home-owner-revenue-month" tone="primary" icon={CalendarRange} />}
            {mayReadExpenses && <StatCell label={t("home.owner.netMonth")} value={money(loaded.netMinor)} onOpen={() => onNavigate("/expenses")} testId="home-owner-net-month" tone="primary" icon={TrendingUp} />}
          </StatStrip>
        </Section>
      )}
      {loaded !== null && (
        <Section title={t("home.owner.alerts")} testId="home-owner-alerts">
          {notice !== null && (
            <p className="rounded-card border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-ink shadow-card" data-testid="home-owner-subscription">
              {t("home.owner.subscription").replace("{n}", String(notice.daysLeft)).replace("{date}", notice.endsOn)}
            </p>
          )}
          <Tiles>
            <Tile label={t("home.owner.unread")} value={loaded.unread} onOpen={() => onNavigate("/messages")} testId="home-owner-unread" icon={Mail} />
            <Tile label={t("home.owner.limitRequests")} value={loaded.limitRequests} onOpen={() => onNavigate("/doctors")} testId="home-owner-limit-requests" icon={UsersRound} />
            {mayManageAttendance && <Tile label={t("home.owner.attendanceRequests")} value={loaded.attendanceRequests} onOpen={() => onNavigate("/timesheet")} testId="home-owner-attendance-requests" icon={CalendarCheck} />}
            {mayReadStock && <Tile label={t("home.owner.stockLow")} value={loaded.stock?.low ?? null} onOpen={() => onNavigate("/inventory")} testId="home-owner-stock-low" icon={Package} />}
            {mayReadStock && <Tile label={t("home.owner.stockExpiring")} value={loaded.stock?.expiring ?? null} onOpen={() => onNavigate("/inventory")} testId="home-owner-stock-expiring" icon={Hourglass} />}
            {mayReadStock && <Tile label={t("home.owner.stockExpired")} value={loaded.stock?.expired ?? null} onOpen={() => onNavigate("/inventory")} testId="home-owner-stock-expired" icon={PackageX} />}
          </Tiles>
        </Section>
      )}
    </div>
  );
}
