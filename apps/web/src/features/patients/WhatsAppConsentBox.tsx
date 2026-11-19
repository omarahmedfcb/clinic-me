// The desk's one checkbox (ruled 2026-11-18, no OTP): the patient agreed aloud to WhatsApp on this number. The number reads left to
// right in Latin digits inside the Arabic sentence.
import { useLocale } from "../../i18n/locale-context.tsx";

export function WhatsAppConsentBox({ phone, checked, onChange, testId }: { phone: string; checked: boolean; onChange: (next: boolean) => void; testId: string }) {
  const { t } = useLocale();
  const [before, after = ""] = t("consent.whatsapp.box").split("{phone}");
  return (
    <label className="flex items-start gap-2 text-sm text-ink">
      <input type="checkbox" className="mt-1" data-testid={testId} checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{before}<bdi dir="ltr">{phone.trim()}</bdi>{after}</span>
    </label>
  );
}
