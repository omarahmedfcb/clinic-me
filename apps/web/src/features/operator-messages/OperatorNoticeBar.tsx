// Step 8 C: the bar a clinic admin sees on every screen while a message from the system's operator is unread. Polled, never pushed.
// It names the count and opens the inbox; the message itself is read there, where the read is recorded.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { NOTIFICATION_POLL_MS } from "../../lib/polling.ts";
import { loadUnread } from "./operator-messages-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function OperatorNoticeBar({ authFetch, onOpen, refreshKey }: { authFetch: AuthFetch; onOpen: () => void; refreshKey?: string }) {
  const { t } = useLocale();
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    const count = await loadUnread(authFetch);
    if (count !== null) setUnread(count);
  }, [authFetch]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), NOTIFICATION_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh, refreshKey]);

  if (unread === 0) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-primary bg-primary-soft px-4 py-2 text-sm text-ink" data-testid="operator-notice-bar">
      <span>{t("operatorMessages.bar").replace("{count}", String(unread))}</span>
      <Button size="sm" variant="secondary" onClick={onOpen} data-testid="operator-notice-open">{t("operatorMessages.open")}</Button>
    </div>
  );
}
