// The patient's file: WhatsApp consent, where it came from, who recorded it and when (clinic time); «تسجيل موافقة شفهية» records it for
// the current phone when there is none, and revocation takes a reason (founder's review, 2026-11-19).
import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadConsent, recordConsent, revokeConsent, type WhatsAppConsent } from "./whatsapp-consent-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function WhatsAppConsentPanel({ authFetch, patientId, canRevoke }: { authFetch: AuthFetch; patientId: string; canRevoke: boolean }) {
  const { t } = useLocale();
  const [consent, setConsent] = useState<WhatsAppConsent | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadConsent(authFetch, patientId).then((loaded) => { if (!cancelled) setConsent(loaded); });
    return () => { cancelled = true; };
  }, [authFetch, patientId]);

  if (consent === null) return null;
  const record = async () => {
    const recorded = await recordConsent(authFetch, patientId);
    if (recorded !== null) { setConsent(recorded); setError(null); }
  };
  const revoke = async () => {
    const result = await revokeConsent(authFetch, patientId, reason);
    if (!result.ok) { setError(refusalText(result, t)); return; }
    setConsent(result.consent); setRevoking(false); setReason(""); setError(null);
  };

  return (
    <section className="grid gap-1 rounded-card border border-border/70 bg-surface-raised px-card-x py-card-y shadow-card" data-testid="whatsapp-consent">
      <h3 className="mb-1 flex items-center gap-2 font-heading text-base font-bold text-ink">
        <MessageCircle size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-primary" />{t("consent.whatsapp.title")}
      </h3>
      <p className="text-sm text-ink" data-testid="whatsapp-consent-state">{t(`consent.whatsapp.${consent.state}` as TranslationKey)}</p>
      {consent.source !== null && (
        <p className="text-xs text-ink-muted" data-testid="whatsapp-consent-recorded">
          {`${t(`consent.whatsapp.source.${consent.source}` as TranslationKey)} · ${t("consent.whatsapp.recorded").replace("{who}", consent.recordedBy ?? "").replace("{time}", consent.clinicTime ?? "")}`}
        </p>
      )}
      {consent.reason !== null && <p className="text-xs text-ink-muted" dir="auto">{t("consent.whatsapp.reasonShown").replace("{reason}", consent.reason)}</p>}
      {canRevoke && consent.state !== "GRANTED" && (
        <div>
          <Button size="sm" variant="secondary" data-testid="whatsapp-consent-record" onClick={() => void record()}>
            {t("consent.whatsapp.record")}
          </Button>
        </div>
      )}
      {canRevoke && consent.state === "GRANTED" && !revoking && (
        <div><Button size="sm" variant="ghost" data-testid="whatsapp-consent-revoke" onClick={() => setRevoking(true)}>{t("consent.whatsapp.revoke")}</Button></div>
      )}
      {revoking && (
        <div className="grid gap-2">
          <TextInput label={t("consent.whatsapp.reason")} value={reason} data-testid="whatsapp-consent-reason" onChange={(event) => setReason(event.target.value)} />
          {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={reason.trim() === ""} data-testid="whatsapp-consent-confirm" onClick={() => void revoke()}>{t("consent.whatsapp.confirmRevoke")}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setRevoking(false); setReason(""); setError(null); }}>{t("consent.whatsapp.cancel")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
