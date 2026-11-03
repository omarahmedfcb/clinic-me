// Step 9 C: the operator's WhatsApp switch, replacing #236's minimal prompt. Disabling says what it ends before it is done.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Textarea } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { setWhatsAppEnabled, type Clinic } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

const DISABLE_ENDS: TranslationKey[] = [
  "console.whatsapp.ends.connection",
  "console.whatsapp.ends.credential",
  "console.whatsapp.ends.bot",
  "console.whatsapp.ends.notice",
  "console.whatsapp.ends.reconnect",
];

export function WhatsAppControl({ clinic, onChanged }: { clinic: Clinic; onChanged: () => void }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const disabling = clinic.whatsappEnabled;

  async function confirm(): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await setWhatsAppEnabled(clinic.tenantId, { enabled: !disabling, reason });
    setBusy(false);
    if (!result.ok) {
      setRefusal(refusalText(t, result.code, result.params));
      return;
    }
    setOpen(false);
    setReason("");
    onChanged();
  }

  return (
    <>
      <span className="inline-flex items-center gap-1">
        <span className={disabling ? "text-xs text-success" : "text-xs text-ink-subtle"} data-testid={`whatsapp-state-${clinic.tenantId}`}>
          {t(disabling ? "console.whatsapp.on" : "console.whatsapp.off")}
        </span>
        <Button size="sm" variant="ghost" data-testid={`whatsapp-enabled-${clinic.tenantId}`} onClick={() => { setOpen(true); setRefusal(null); }}>
          {t(disabling ? "platform.whatsappDisable" : "platform.whatsappEnable")}
        </Button>
      </span>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={`${t(disabling ? "platform.whatsappDisable" : "platform.whatsappEnable")} · ${clinic.name}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t("platform.dismiss")}</Button>
            <Button
              variant={disabling ? "danger" : "primary"}
              loading={busy}
              disabled={reason.trim() === ""}
              data-testid="whatsapp-confirm"
              onClick={() => void confirm()}
            >
              {t(disabling ? "console.whatsapp.confirmDisable" : "console.whatsapp.confirmEnable")}
            </Button>
          </>
        }
      >
        <div className="space-y-3" data-testid="whatsapp-dialog">
          {disabling ? (
            <div className="rounded-lg border border-danger bg-danger-soft p-3 text-sm" data-testid="whatsapp-disable-warning">
              <p className="font-medium text-ink">{t("console.whatsapp.disableWarning")}</p>
              <ul className="mt-1 list-disc space-y-1 ps-5 text-ink-muted">
                {DISABLE_ENDS.map((key) => <li key={key}>{t(key)}</li>)}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">{t("console.whatsapp.enableNote")}</p>
          )}
          <Textarea
            label={t(disabling ? "console.whatsapp.disableReason" : "console.whatsapp.enableReason")}
            rows={2}
            value={reason}
            data-testid="whatsapp-reason"
            onChange={(e) => setReason(e.target.value)}
          />
          {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="whatsapp-refusal">{refusal}</p>}
        </div>
      </Modal>
    </>
  );
}
