// HOME-DESIGN §8 (ruled 2026-11-22): «لوحة الإدارة», the owner's blocks for a practising owner or admin, whose home is the doctor's day.
// The non-practising owner's home component, so each block keeps its capability; the desk's check-in action stays off it (#317 preview).
import { useMemo } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate } from "../../i18n/time.ts";
import { useSession } from "../auth/session.tsx";
import { OwnerHome } from "./OwnerHome.tsx";

const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

export function DashboardPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t, locale } = useLocale();
  const { authFetch } = useSession();
  const now = useMemo(() => new Date(), []);
  return (
    <div className="mx-auto grid max-w-6xl gap-4" data-testid="dashboard">
      <div>
        <h1 className="font-heading text-2xl font-bold text-ink">{t("shell.nav.dashboard")}</h1>
        <p className="numeric text-sm text-ink-muted">{formatDate(now, locale, FULL_DATE)}</p>
      </div>
      <OwnerHome authFetch={authFetch} onNavigate={onNavigate} now={now} />
    </div>
  );
}
