// OFFLINE-ASSESSMENT §6 (ruled 2026-11-21): on every screen, a banner while the line is down and while any write still waits to be resent;
// it clears by itself once the line is back and nothing is waiting. Not the WhatsApp banner (ConnectionBanner.tsx), which is the clinic's.
import { useSyncExternalStore } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { connectionState, subscribeToConnection } from "../../lib/connection.ts";

export function NetworkBanner() {
  const { t } = useLocale();
  const { online, waiting } = useSyncExternalStore(subscribeToConnection, connectionState, connectionState);
  if (online && waiting === 0) return null;
  return (
    <div role="status" aria-live="polite" data-testid="network-banner" data-online={online ? "true" : "false"}
      className={`sticky top-0 z-50 border-b px-4 py-2 text-center text-sm ${online ? "border-success bg-success-soft text-ink" : "border-warning bg-warning-soft text-ink"}`}>
      {online ? t("network.back") : t("network.lost")}
      {waiting > 0 && <span className="numeric ms-2 font-medium" data-testid="network-waiting">{t("network.waiting").replace("{count}", String(waiting))}</span>}
    </div>
  );
}
