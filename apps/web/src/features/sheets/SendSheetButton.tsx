// CHARTS-DESIGN §17: «إرسال واتساب» beside a sheet's «طباعة», inside a visit only. Its line says where the latest send stands: sent,
// queued, or held (no approved template, no connection) in words; a refusal says why nothing was sent.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatTime } from "../../i18n/time.ts";
import { loadSends, sendSheet, type SheetKind, type SheetSend } from "./sheets-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function SendSheetButton({ authFetch, appointmentId, kind, disabled = false }: { authFetch: AuthFetch; appointmentId: string; kind: SheetKind; disabled?: boolean }) {
  const { t, locale } = useLocale();
  const [latest, setLatest] = useState<SheetSend | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadSends(authFetch, appointmentId).then((sends) => { if (!cancelled) setLatest(sends.find((send) => send.kind === kind) ?? null); });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId, kind]);

  const send = async () => {
    setBusy(true);
    const result = await sendSheet(authFetch, appointmentId, kind);
    setBusy(false);
    if (!result.ok) { setRefused(refusalText(result, t)); return; }
    setRefused(null);
    setLatest({ id: result.id, kind, sentAt: new Date().toISOString(), status: "PENDING", state: result.state });
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button size="sm" variant="ghost" disabled={disabled || busy} loading={busy} data-testid={`send-${kind}`} onClick={() => void send()}>{t("sheets.send")}</Button>
      {refused !== null ? (
        <span role="alert" className="text-xs text-danger" data-testid={`send-${kind}-line`}>{refused}</span>
      ) : latest !== null && (
        <span className="text-xs text-ink-muted" data-testid={`send-${kind}-line`}>
          {`${formatTime(latest.sentAt, locale)} — ${t(`sheets.state.${latest.state}` as TranslationKey)}`}
        </span>
      )}
    </span>
  );
}
