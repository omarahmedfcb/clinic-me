// Step 8 C and G2c: the bar a clinic admin sees on every screen while an operator message, or a team reply in one of the clinic's
// conversations, is unread for this admin. Polled, never pushed; it opens the messages page, where the read is recorded.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { NOTIFICATION_POLL_MS } from "../../lib/polling.ts";
import { loadUnread } from "./operator-messages-api.ts";
import { loadThreads } from "./team-threads-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function OperatorNoticeBar({ authFetch, onOpen, refreshKey }: { authFetch: AuthFetch; onOpen: () => void; refreshKey?: string }) {
  const { t } = useLocale();
  const [unread, setUnread] = useState(0);
  const [teamUnread, setTeamUnread] = useState(0);

  const refresh = useCallback(async () => {
    const [count, threads] = await Promise.all([loadUnread(authFetch), loadThreads(authFetch)]);
    if (count !== null) setUnread(count);
    if (threads !== null) setTeamUnread(threads.unread);
  }, [authFetch]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), NOTIFICATION_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh, refreshKey]);

  if (unread === 0 && teamUnread === 0) return null;
  const parts = [
    ...(unread > 0 ? [t("operatorMessages.bar").replace("{count}", String(unread))] : []),
    ...(teamUnread > 0 ? [t("teamThreads.bar").replace("{count}", String(teamUnread))] : []),
  ];
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-primary bg-primary-soft px-4 py-2 text-sm text-ink" data-testid="operator-notice-bar">
      <span>{parts.join(" · ")}</span>
      <Button size="sm" variant="secondary" onClick={onOpen} data-testid="operator-notice-open">{t("operatorMessages.open")}</Button>
    </div>
  );
}
