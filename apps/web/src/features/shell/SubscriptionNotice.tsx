// From #204 (Omar), approved 2026-11-03: an admin or owner is told, on every screen, when the platform subscription ends inside the
// last fortnight. Renewal is arranged with the vendor outside the app, so it only says when; the server sends null to everyone else.
import { useLocale } from "../../i18n/locale-context.tsx";

export function SubscriptionNotice({ notice }: { notice: { endsOn: string; daysLeft: number } | null | undefined }) {
  const { t } = useLocale();
  if (notice == null) return null;
  const text =
    notice.daysLeft <= 0 ? t("shell.subscription.endsToday") : notice.daysLeft === 1 ? t("shell.subscription.endsTomorrow") : t("shell.subscription.endsIn").replace("{days}", String(notice.daysLeft));
  return (
    <p role="status" data-testid="subscription-banner" className="border-b border-border bg-warning-soft px-4 py-2 text-sm text-warning">
      {text} <span className="numeric">({notice.endsOn})</span>
    </p>
  );
}
