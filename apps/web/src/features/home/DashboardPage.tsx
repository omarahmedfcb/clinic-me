// HOME-DESIGN §8 (ruled 2026-11-22): «لوحة الإدارة», the owner's blocks for a practising owner or admin, whose home is the doctor's day.
// The non-practising owner's home component, so each block keeps its capability; the desk's check-in action stays off it (#317 preview).
import { useMemo } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { OwnerHome } from "./OwnerHome.tsx";

export function DashboardPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useLocale();
  const { authFetch } = useSession();
  const now = useMemo(() => new Date(), []);
  return (
    <div className="mx-auto grid max-w-4xl gap-6" data-testid="dashboard">
      <h1 className="text-lg font-semibold text-ink">{t("shell.nav.dashboard")}</h1>
      <OwnerHome authFetch={authFetch} onNavigate={onNavigate} now={now} checkIn={false} />
    </div>
  );
}
