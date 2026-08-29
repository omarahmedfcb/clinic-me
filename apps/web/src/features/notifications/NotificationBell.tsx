import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { useSession } from "../auth/session.tsx";

/**
 * The notification bell: an unread count, a dropdown of recent items, and mark-as-read.
 *
 * ## Polling, at fifteen seconds
 *
 * `ARCHITECTURE.md` locks realtime to 15-second polling rather than SSE in V1, and that holds here
 * for a reason stronger than consistency: **the latency a receptionist would accept is not the
 * notification's, it is the patient's.** A WhatsApp booking that appears within fifteen seconds is
 * indistinguishable from instant, because nobody is standing at the desk waiting for it. The one
 * case that would feel slow — a patient physically present while reception books — is not a
 * notification case at all, since the receptionist is the one doing the booking.
 *
 * So the bell polls one count endpoint, which is deliberately the cheapest query in the module, and
 * fetches the list only when opened.
 *
 * ## No sound here, and that is a scoping decision rather than an omission
 *
 * PHASE-2.md §16 answers the autoplay question, but sound needs a mute control that persists, and
 * a control is a setting — which this scope excludes. Shipping audio with no way to turn it off in
 * a shared, public-facing reception room would be the wrong half to ship first.
 */

interface NotificationItem {
  id: string;
  kind: "APPOINTMENT_BOOKED" | "APPOINTMENT_CANCELLED" | "APPOINTMENT_RESCHEDULED";
  occurredAt: string;
  source: string;
  payload: { patientName?: string | null; start?: string; from?: string; reason?: string | null };
  read: boolean;
}

const POLL_MS = 15_000;

export function NotificationBell() {
  const { t } = useLocale();
  const { authFetch } = useSession();

  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(async (): Promise<void> => {
    try {
      const response = await authFetch("/api/notifications/count");
      if (!response.ok) return;
      setUnread(((await response.json()) as { unread: number }).unread);
    } catch {
      // A failed poll is not worth telling anyone about; the next one is fifteen seconds away.
    }
  }, [authFetch]);

  useEffect(() => {
    void refreshCount();
    const timer = window.setInterval(() => void refreshCount(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshCount]);

  /** Closing on an outside click, so the panel does not sit over the screen behind it. */
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent): void => {
      if (panel.current !== null && !panel.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  async function toggle(): Promise<void> {
    const next = !open;
    setOpen(next);
    if (!next) return;

    setLoading(true);
    try {
      const response = await authFetch("/api/notifications");
      if (response.ok) setItems(((await response.json()) as { items: NotificationItem[] }).items);
    } finally {
      setLoading(false);
    }
  }

  async function markAllRead(): Promise<void> {
    const ids = items.filter((item) => !item.read).map((item) => item.id);
    if (ids.length === 0) return;

    const response = await authFetch("/api/notifications/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) return;

    setItems((current) => current.map((item) => ({ ...item, read: true })));
    await refreshCount();
  }

  const time = new Intl.DateTimeFormat("ar-EG", {
    timeZone: "Africa/Cairo",
    dateStyle: "short",
    timeStyle: "short",
    hour12: false,
  });

  return (
    <div className="relative" ref={panel}>
      <Button variant="ghost" size="sm" onClick={() => void toggle()}>
        {t("notifications.open")}
        {unread > 0 && (
          <span className="ms-2 rounded-full bg-danger px-1.5 py-0.5 text-[11px] text-white">
            {unread}
          </span>
        )}
      </Button>

      {open && (
        /*
          `end-0` is a logical property -- the panel hangs from the inline END of the bell, which is
          the left in Arabic and the right in English. web-logical-properties.spec.ts fails the
          build on a physical side, and a dropdown is exactly where a hardcoded one goes unnoticed:
          it is accidentally correct in whichever language it was written in.
        */
        <div className="absolute end-0 z-20 mt-2 w-80 rounded-xl border border-border bg-surface shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-semibold">{t("notifications.title")}</span>
            {items.some((item) => !item.read) && (
              <Button variant="ghost" size="sm" onClick={() => void markAllRead()}>
                {t("notifications.markAllRead")}
              </Button>
            )}
          </div>

          <ul className="max-h-96 overflow-y-auto">
            {loading && <li className="px-3 py-4 text-sm text-ink-muted">…</li>}

            {!loading && items.length === 0 && (
              <li className="px-3 py-6 text-center text-sm text-ink-muted">
                {t("notifications.empty")}
              </li>
            )}

            {items.map((item) => (
              <li
                key={item.id}
                className={
                  item.read
                    ? "border-b border-border px-3 py-2 last:border-b-0"
                    : "border-b border-border bg-accent-soft/40 px-3 py-2 last:border-b-0"
                }
              >
                <div className="flex items-center gap-2">
                  {!item.read && (
                    <span
                      aria-label={t("notifications.unread")}
                      className="size-1.5 shrink-0 rounded-full bg-accent"
                    />
                  )}
                  <span className="text-sm font-medium">
                    {t(`notifications.kind.${item.kind}` as TranslationKey)}
                  </span>
                  <span className="ms-auto text-[11px] text-ink-muted">
                    {t(`notifications.source.${item.source}` as TranslationKey)}
                  </span>
                </div>

                <p className="mt-0.5 text-sm text-ink-subtle">
                  {item.payload.patientName ?? ""}
                  {item.payload.start !== undefined && ` · ${time.format(new Date(item.payload.start))}`}
                </p>

                {item.payload.reason != null && item.payload.reason !== "" && (
                  <p className="text-xs text-ink-muted">{item.payload.reason}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
