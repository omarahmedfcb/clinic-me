// SCHEDULE-DESIGN §7: a booking the desk made past a daily cap, waiting for the doctor. «بانتظار موافقتك» to the doctor, «بانتظار موافقة الطبيب» to the desk.
import { useLocale } from "../../i18n/locale-context.tsx";

export function PendingBadge({ forDoctor }: { forDoctor: boolean }) {
  const { t } = useLocale();
  return (
    <span className="inline-flex items-center rounded-full border border-warning bg-warning-soft px-2 py-0.5 text-xs text-warning" data-testid="pending-badge">
      {t(forDoctor ? "pending.badgeDoctor" : "pending.badgeDesk")}
    </span>
  );
}
